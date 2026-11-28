// Fetches a reviewed list of O*NET occupations into the `onet_occupations_staging`
// collection (raw, pre-review data). Does NOT touch jobs or skills.
// Safe to re-run: records are upserted by source + sourceCode.
// Run with `npm run sync:onet` from server/ (needs ONET_API_KEY in server/.env).

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const envFile = join(import.meta.dirname, '../../.env');
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const { mongoUri, dbName } = await import('../config.js');
const { connectDb, closeDb, getDb } = await import('../db/db.js');
const { fetchOccupation } = await import('../services/onetClient.js');

// Codes confirmed from O*NET keyword search on 2026-11-27.
const OCCUPATION_CODES = [
  '17-2051.00', // Civil Engineers (traditional industry)
  '13-2011.00', // Accountants and Auditors (traditional industry)
  '29-1141.00', // Registered Nurses (traditional industry)
  '15-1252.00', // Software Developers
  '15-2051.00' // Data Scientists
];

await connectDb(mongoUri, dbName);
try {
  const staging = getDb().collection('onet_occupations_staging');
  const runs = getDb().collection('onet_sync_runs');
  await staging.createIndex({ source: 1, sourceCode: 1 }, { unique: true });

  const runId = randomUUID();
  const startedAt = new Date();
  const failures: { code: string; error: string }[] = [];
  let succeeded = 0;

  for (const code of OCCUPATION_CODES) {
    try {
      const { occupation, skills, technologyCategories } = await fetchOccupation(code);
      // Only written after every resource succeeded, so a failure never
      // overwrites the last complete record with a partial one.
      await staging.updateOne(
        { source: 'onet', sourceCode: code },
        {
          $set: {
            // Not confirmed from the API response, so left null rather than guessed.
            sourceVersion: null,
            fetchedAt: new Date(),
            runId,
            occupation,
            skills,
            technologyCategories,
            validationStatus: 'pending'
          }
        },
        { upsert: true }
      );
      succeeded++;
      console.log(
        `ok   ${code} ${occupation.title}: ${skills.length} skills, ${technologyCategories.length} technology categories`
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push({ code, error: message });
      console.log(`FAIL ${code}: ${message}`);
    }
  }

  await runs.insertOne({
    runId,
    source: 'onet',
    startedAt,
    finishedAt: new Date(),
    requested: OCCUPATION_CODES.length,
    succeeded,
    failed: failures.length,
    failures
  });
  console.log(
    `\nRun ${runId}: ${succeeded}/${OCCUPATION_CODES.length} ok; staging now holds ${await staging.countDocuments()} records`
  );
  if (failures.length) process.exitCode = 1;
} finally {
  await closeDb();
}
