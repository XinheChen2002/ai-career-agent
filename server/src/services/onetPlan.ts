// Pure planning step for publishing staged O*NET data. Reads nothing and
// writes nothing: it takes the data in and returns what a publish WOULD do.

import type { OnetJobMapping } from '../data/onet-mapping.js';

export interface StagedOccupation {
  sourceCode: string;
  occupation: { code?: string; title?: string; description?: string };
  skills: { id: string; name: string; description?: string }[];
}

export interface PlanInput {
  staged: StagedOccupation[];
  jobMapping: Record<string, OnetJobMapping>;
  skillMatches: Record<string, string>;
  existingJobs: { _id: string; externalIds?: { onet?: string } }[];
  existingSkills: { _id: string; name: string; externalId?: string }[];
  existingJobSkillIds: Set<string>;
}

export type Action = 'create' | 'update' | 'unchanged';

export interface PublishPlan {
  jobs: { jobId: string; onetCode: string; title: string; action: Action }[];
  skills: { skillId: string; externalId: string; name: string; action: Action }[];
  jobSkills: { id: string; jobId: string; skillId: string; action: 'create' | 'unchanged' }[];
  /** Staged occupations with no entry in the mapping table. */
  unmappedOccupations: string[];
  /** New skills whose name equals an existing skill's name: a human should decide. */
  possibleDuplicateSkills: { newSkillId: string; existingSkillId: string; name: string }[];
}

/** "2.A.1.e" -> "onet-2-a-1-e": a stable slug, so re-runs hit the same document. */
export function onetSkillId(elementId: string): string {
  return `onet-${elementId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

export function buildPlan(input: PlanInput): PublishPlan {
  const jobsById = new Map(input.existingJobs.map((j) => [j._id, j]));
  const skillsById = new Map(input.existingSkills.map((s) => [s._id, s]));
  const skillsByName = new Map(input.existingSkills.map((s) => [s.name.toLowerCase(), s._id]));
  const plan: PublishPlan = {
    jobs: [],
    skills: [],
    jobSkills: [],
    unmappedOccupations: [],
    possibleDuplicateSkills: []
  };
  const plannedSkills = new Set<string>();

  for (const staged of input.staged) {
    const mapping = input.jobMapping[staged.sourceCode];
    if (!mapping) {
      plan.unmappedOccupations.push(staged.sourceCode);
      continue;
    }
    const existingJob = jobsById.get(mapping.jobId);
    const jobAction: Action = !existingJob
      ? 'create'
      : existingJob.externalIds?.onet === staged.sourceCode
        ? 'unchanged'
        : 'update';
    plan.jobs.push({
      jobId: mapping.jobId,
      onetCode: staged.sourceCode,
      title: staged.occupation.title ?? staged.sourceCode,
      action: jobAction
    });

    for (const element of staged.skills) {
      const skillId = input.skillMatches[element.id] ?? onetSkillId(element.id);
      if (!plannedSkills.has(skillId)) {
        plannedSkills.add(skillId);
        const existing = skillsById.get(skillId);
        const matched = element.id in input.skillMatches;
        // An existing, human-matched skill gets only its externalId added.
        const skillAction: Action = !existing
          ? 'create'
          : existing.externalId === element.id
            ? 'unchanged'
            : matched
              ? 'update'
              : 'unchanged';
        plan.skills.push({ skillId, externalId: element.id, name: element.name, action: skillAction });
        const sameName = skillsByName.get(element.name.toLowerCase());
        if (!existing && sameName) {
          plan.possibleDuplicateSkills.push({
            newSkillId: skillId,
            existingSkillId: sameName,
            name: element.name
          });
        }
      }
      const id = `${mapping.jobId}:${skillId}`;
      plan.jobSkills.push({
        id,
        jobId: mapping.jobId,
        skillId,
        action: input.existingJobSkillIds.has(id) ? 'unchanged' : 'create'
      });
    }
  }
  return plan;
}
