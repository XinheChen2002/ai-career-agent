// Exports the data currently in MongoDB as JSON. Read-only.
//   npm run export:json            -> writes reports/data-export.json and prints a summary
//   npm run export:json -- --stdout -> prints only the JSON (e.g. to pipe into jq)
// Exports jobs (in the same shape GET /jobs returns), skills and jobSkills.
// With --with-staging it also includes the raw O*NET records (onet_occupations_staging),
// which the analysis notebook in this folder uses.
// Users and plans are left out on purpose: they hold password hashes and personal data.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const envFile = join(import.meta.dirname, '../../.env');
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const { mongoUri, dbName } = await import('../config.js');
const { connectDb, closeDb, getDb } = await import('./db.js');
const { getJobs } = await import('./jobs-repository.js');
const { skillsCollection } = await import('./collections.js');

const toStdout = process.argv.includes('--stdout');
const withStaging = process.argv.includes('--with-staging');

await connectDb(mongoUri, dbName);
try {
  const jobs = await getJobs();
  const skills = (await skillsCollection().find().sort({ _id: 1 }).toArray()).map(({ _id, ...rest }) => ({
    id: _id,
    ...rest
  }));
  const jobSkills = (await getDb().collection('jobSkills').find().sort({ _id: 1 }).toArray()).map(
    ({ _id, ...rest }) => ({ id: _id, ...rest })
  );

  const onetStaging = withStaging
    ? await getDb().collection('onet_occupations_staging').find().sort({ sourceCode: 1 }).toArray()
    : undefined;
  const data = { exportedAt: new Date().toISOString(), database: dbName, jobs, skills, jobSkills, onetStaging };
  const json = JSON.stringify(data, null, 2);

  if (toStdout) {
    console.log(json);
  } else {
    const outDir = join(import.meta.dirname, '../../reports');
    mkdirSync(outDir, { recursive: true });
    const outFile = join(outDir, 'data-export.json');
    writeFileSync(outFile, json);
    console.log(`${jobs.length} jobs, ${skills.length} skills, ${jobSkills.length} jobSkills`);
    console.log(`Exported to ${outFile}`);
  }
} finally {
  await closeDb();
}
