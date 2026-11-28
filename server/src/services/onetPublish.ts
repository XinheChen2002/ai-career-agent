// Publishes staged O*NET data into jobs / skills / jobSkills.
//
// Rules (from the O*NET integration guide):
//  - Never overwrites an existing document: new documents use $setOnInsert.
//  - A matched existing job only gets its external id, version and sync time;
//    its title, description, industry and skills stay as written by hand.
//  - Nothing is deleted.
//  - Before writing, the previous state of every job it will update, and the ids
//    it will create, are saved to a backup file so the change can be undone.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AnyBulkWriteOperation, Db, Document } from 'mongodb';
import { onetJobMapping, onetSkillMatches } from '../data/onet-mapping.js';
import { buildPlan, onetSkillId, type PublishPlan, type StagedOccupation } from './onetPlan.js';

export interface PublishResult {
  plan: PublishPlan;
  /** Set only when `apply` was true. */
  backupFile?: string;
}

export async function publishOnet(
  db: Db,
  options: { apply: boolean; backupDir: string }
): Promise<PublishResult> {
  const stagingCol = db.collection('onet_occupations_staging');
  const jobsCol = db.collection<Document>('jobs');
  const skillsCol = db.collection<Document>('skills');
  const jobSkillsCol = db.collection<Document>('jobSkills');

  const staged = (await stagingCol.find({ source: 'onet' }).toArray()) as unknown as (StagedOccupation & {
    sourceVersion: string | null;
  })[];
  const plan = buildPlan({
    staged,
    jobMapping: onetJobMapping,
    skillMatches: onetSkillMatches,
    existingJobs: (await jobsCol.find({}, { projection: { externalIds: 1 } }).toArray()) as never,
    existingSkills: (await skillsCol.find({}, { projection: { name: 1, externalId: 1 } }).toArray()) as never,
    existingJobSkillIds: new Set(
      (await jobSkillsCol.find({}, { projection: { _id: 1 } }).toArray()).map((d) => String(d._id))
    )
  });
  if (!options.apply) return { plan };

  const now = new Date();
  const versionOf = new Map(staged.map((s) => [s.sourceCode, s.sourceVersion ?? null]));
  const skillIdOf = (elementId: string) => onetSkillMatches[elementId] ?? onetSkillId(elementId);

  // 1. Backup, before any write.
  const updatedJobIds = plan.jobs.filter((j) => j.action === 'update').map((j) => j.jobId);
  const backup = {
    createdAt: now.toISOString(),
    jobsBeforeUpdate: await jobsCol.find({ _id: { $in: updatedJobIds } as never }).toArray(),
    createdJobIds: plan.jobs.filter((j) => j.action === 'create').map((j) => j.jobId),
    createdSkillIds: plan.skills.filter((s) => s.action === 'create').map((s) => s.skillId),
    updatedSkillIds: plan.skills.filter((s) => s.action === 'update').map((s) => s.skillId),
    createdJobSkillIds: plan.jobSkills.filter((l) => l.action === 'create').map((l) => l.id)
  };
  mkdirSync(options.backupDir, { recursive: true });
  const backupFile = join(options.backupDir, `onet-publish-backup-${now.toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(backupFile, JSON.stringify(backup, null, 2));

  // 2. Skills first, so jobs never point at a skill that does not exist yet.
  const skillOps: AnyBulkWriteOperation<Document>[] = [];
  const seenSkills = new Set<string>();
  for (const s of staged) {
    for (const element of s.skills) {
      const skillId = skillIdOf(element.id);
      if (seenSkills.has(skillId)) continue;
      seenSkills.add(skillId);
      const action = plan.skills.find((p) => p.skillId === skillId)?.action;
      if (action === 'create') {
        skillOps.push({
          updateOne: {
            filter: { _id: skillId as never },
            update: {
              $setOnInsert: {
                name: element.name,
                prerequisiteIds: [],
                source: 'onet',
                externalId: element.id
              }
            },
            upsert: true
          }
        });
      } else if (action === 'update') {
        skillOps.push({
          updateOne: {
            filter: { _id: skillId as never },
            update: { $set: { source: 'onet', externalId: element.id } }
          }
        });
      }
    }
  }
  if (skillOps.length) await skillsCol.bulkWrite(skillOps);

  // 3. Jobs.
  const jobOps: AnyBulkWriteOperation<Document>[] = [];
  for (const s of staged) {
    const job = plan.jobs.find((j) => j.onetCode === s.sourceCode);
    if (!job || job.action === 'unchanged') continue;
    const sourceVersion = versionOf.get(s.sourceCode) ?? null;
    if (job.action === 'create') {
      jobOps.push({
        updateOne: {
          filter: { _id: job.jobId as never },
          update: {
            $setOnInsert: {
              title: s.occupation.title,
              industry: onetJobMapping[s.sourceCode]!.industry,
              description: s.occupation.description ?? '',
              skills: s.skills.map((e) => ({ id: skillIdOf(e.id), name: e.name })),
              externalIds: { onet: s.sourceCode },
              source: 'onet',
              sourceVersion,
              syncedAt: now
            }
          },
          upsert: true
        }
      });
    } else {
      jobOps.push({
        updateOne: {
          filter: { _id: job.jobId as never },
          update: { $set: { 'externalIds.onet': s.sourceCode, sourceVersion, syncedAt: now } }
        }
      });
    }
  }
  if (jobOps.length) await jobsCol.bulkWrite(jobOps);

  // 4. Job-skill links.
  const linkOps: AnyBulkWriteOperation<Document>[] = plan.jobSkills
    .filter((l) => l.action === 'create')
    .map((l) => ({
      updateOne: {
        filter: { _id: l.id as never },
        update: {
          $setOnInsert: { jobId: l.jobId, skillId: l.skillId, source: 'onet', syncedAt: now }
        },
        upsert: true
      }
    }));
  if (linkOps.length) await jobSkillsCol.bulkWrite(linkOps);
  await jobSkillsCol.createIndex({ jobId: 1 });
  await jobSkillsCol.createIndex({ skillId: 1 });

  // 5. Mark what was published.
  const codes = plan.jobs.map((j) => j.onetCode);
  await stagingCol.updateMany(
    { source: 'onet', sourceCode: { $in: codes } },
    { $set: { validationStatus: 'published', publishedAt: now } }
  );
  return { plan, backupFile };
}
