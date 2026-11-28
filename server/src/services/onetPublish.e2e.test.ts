import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { closeDb, connectDb, getDb } from '../db/db.js';
import { publishOnet } from './onetPublish.js';

let mongod: MongoMemoryServer;
const backupDir = mkdtempSync(join(tmpdir(), 'onet-backup-'));

const staged = (code: string, title: string) => ({
  source: 'onet',
  sourceCode: code,
  sourceVersion: null,
  validationStatus: 'pending',
  occupation: { code, title, description: `About ${title}` },
  skills: [{ id: '2.A.1.e', name: 'Mathematics' }, { id: '2.A.1.a', name: 'Reading Comprehension' }],
  technologyCategories: []
});

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDb(mongod.getUri(), 'test');
});
beforeEach(async () => {
  const db = getDb();
  for (const name of ['jobs', 'skills', 'jobSkills', 'onet_occupations_staging']) {
    await db.collection(name).deleteMany({});
  }
  await db.collection('onet_occupations_staging').insertMany([
    staged('17-2051.00', 'Civil Engineers'),
    staged('15-2051.00', 'Data Scientists')
  ]);
  await db.collection('jobs').insertOne({
    _id: 'data-scientist' as never,
    title: 'Data Scientist',
    industry: 'Data',
    description: 'Hand-written.',
    skills: [{ id: 'python', name: 'Python' }]
  });
});
afterAll(async () => {
  await closeDb();
  await mongod.stop();
});

test('a dry run writes nothing', async () => {
  await publishOnet(getDb(), { apply: false, backupDir });
  expect(await getDb().collection('skills').countDocuments()).toBe(0);
  expect(await getDb().collection('jobs').countDocuments()).toBe(1);
});

test('apply creates new data and only adds the external id to a matched job', async () => {
  const { backupFile } = await publishOnet(getDb(), { apply: true, backupDir });
  const db = getDb();
  expect(backupFile).toBeTruthy();
  const civil = await db.collection('jobs').findOne({ _id: 'civil-engineer' as never });
  expect(civil).toMatchObject({ title: 'Civil Engineers', externalIds: { onet: '17-2051.00' } });
  const ds = await db.collection('jobs').findOne({ _id: 'data-scientist' as never });
  expect(ds).toMatchObject({
    title: 'Data Scientist',
    description: 'Hand-written.',
    skills: [{ id: 'python', name: 'Python' }],
    externalIds: { onet: '15-2051.00' }
  });
  expect(await db.collection('skills').countDocuments()).toBe(2);
  expect(await db.collection('jobSkills').countDocuments()).toBe(4);
  const skill = await db.collection('skills').findOne({ _id: 'onet-2-a-1-e' as never });
  expect(skill).not.toHaveProperty('difficulty');
  expect(skill).toMatchObject({ prerequisiteIds: [], source: 'onet' });
});

test('applying twice creates no duplicates and changes nothing the second time', async () => {
  await publishOnet(getDb(), { apply: true, backupDir });
  const second = await publishOnet(getDb(), { apply: true, backupDir });
  expect(second.plan.jobs.every((j) => j.action === 'unchanged')).toBe(true);
  expect(second.plan.jobSkills.every((l) => l.action === 'unchanged')).toBe(true);
  expect(await getDb().collection('jobs').countDocuments()).toBe(2);
  expect(await getDb().collection('jobSkills').countDocuments()).toBe(4);
});
