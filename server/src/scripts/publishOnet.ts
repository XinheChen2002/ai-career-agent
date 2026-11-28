// Publishes staged O*NET data into jobs / skills / jobSkills.
//   npm run publish:onet          -> dry run: prints the plan, writes nothing to the database
//   npm run publish:onet:apply    -> writes it (after saving a backup file in reports/)
// Run from server/. See src/services/onetPublish.ts for the rules it follows.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const envFile = join(import.meta.dirname, '../../.env');
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const { mongoUri, dbName } = await import('../config.js');
const { connectDb, closeDb, getDb } = await import('../db/db.js');
const { publishOnet } = await import('../services/onetPublish.js');

const apply = process.argv.includes('--apply');
const reportsDir = join(import.meta.dirname, '../../reports');

await connectDb(mongoUri, dbName);
try {
  const { plan, backupFile } = await publishOnet(getDb(), { apply, backupDir: reportsDir });

  const tally = (rows: { action: string }[]) =>
    ['create', 'update', 'unchanged'].map((a) => `${a} ${rows.filter((r) => r.action === a).length}`).join(', ');
  console.log(`${apply ? 'APPLIED to' : 'DRY RUN against'} "${dbName}"${apply ? '' : ' (nothing is written)'}`);
  console.log(`jobs:      ${tally(plan.jobs)}`);
  for (const j of plan.jobs) console.log(`  ${j.action.padEnd(9)} ${j.jobId}  <- ${j.onetCode} ${j.title}`);
  console.log(`skills:    ${tally(plan.skills)}`);
  console.log(`jobSkills: ${tally(plan.jobSkills)}`);
  console.log(`Unmapped staged occupations: ${plan.unmappedOccupations.join(', ') || 'none'}`);
  console.log(
    `Possible duplicate skills: ${
      plan.possibleDuplicateSkills.map((d) => `${d.name} (${d.newSkillId} vs ${d.existingSkillId})`).join(', ') || 'none'
    }`
  );
  if (backupFile) console.log(`Backup (for undoing): ${backupFile}`);
  else {
    mkdirSync(reportsDir, { recursive: true });
    writeFileSync(join(reportsDir, 'onet-publish-plan.json'), JSON.stringify(plan, null, 2));
    console.log('Plan saved to reports/onet-publish-plan.json. Re-run with --apply (npm run publish:onet:apply) to write it.');
  }
} finally {
  await closeDb();
}
