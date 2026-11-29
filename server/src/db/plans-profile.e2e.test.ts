import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { ObjectId } from 'mongodb';
import { plansCollection, skillsCollection, usersCollection } from './collections.js';
import { closeDb, connectDb } from './db.js';
import { ValidationError } from './errors.js';
import { jobsCollection } from './jobs-repository.js';
import { createPlan, deletePlan, generatePlan, getPlan, listPlans, updateTaskStatus } from './plans-repository.js';
import { getProfile, saveProfile } from './profile-repository.js';

let mongod: MongoMemoryServer;
const maya = new ObjectId();
const leo = new ObjectId();
const mayaId = maya.toHexString();
const leoId = leo.toHexString();

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDb(mongod.getUri(), 'test');
});
afterAll(async () => {
  await closeDb();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([skillsCollection(), jobsCollection(), usersCollection(), plansCollection()].map((c) => c.deleteMany({})));
  await skillsCollection().insertMany([
    { _id: 'python', name: 'Python', prerequisiteIds: [], estimatedHours: 40 },
    { _id: 'pytorch', name: 'PyTorch', prerequisiteIds: ['python'], estimatedHours: 40 }
  ]);
  await jobsCollection().insertMany([
    { _id: 'ai-engineer', title: 'AI Engineer', industry: 'AI', description: 'd', skills: [{ id: 'pytorch', name: 'PyTorch' }] },
    { _id: 'accountant', title: 'Accountant', industry: 'Finance', description: 'd', skills: [] }
  ]);
  const base = { passwordHash: 'x', role: 'jobseeker' as const, currentJobId: null, targetJobId: null, skillIds: [], createdAt: new Date() };
  await usersCollection().insertMany([
    { ...base, _id: maya, email: 'maya@example.com', name: 'Maya' },
    { ...base, _id: leo, email: 'leo@example.com', name: 'Leo' }
  ]);
});

test('a new account has an empty profile; saving replaces the whole profile', async () => {
  expect(await getProfile(mayaId)).toEqual({ currentJobId: null, skillIds: [], targetJobId: null });

  const saved = await saveProfile(mayaId, { skillIds: ['python', 'python'], targetJobId: 'ai-engineer', currentJobId: 'accountant' });
  expect(saved).toEqual({ currentJobId: 'accountant', skillIds: ['python'], targetJobId: 'ai-engineer' });
  expect(await getProfile(mayaId)).toEqual(saved);

  // currentJobId left out clears it; Leo's profile is untouched.
  await saveProfile(mayaId, { skillIds: [], targetJobId: 'ai-engineer' });
  expect((await getProfile(mayaId))?.currentJobId).toBeNull();
  expect(await getProfile(leoId)).toEqual({ currentJobId: null, skillIds: [], targetJobId: null });
});

test('an unknown skill or job rejects the save and keeps the old profile', async () => {
  await saveProfile(mayaId, { skillIds: ['python'], targetJobId: 'ai-engineer' });
  const err = await saveProfile(mayaId, { skillIds: ['nope'], targetJobId: 'ghost', currentJobId: 'ghost2' }).catch((e) => e);
  expect(err).toBeInstanceOf(ValidationError);
  expect(err.details.map((d: { field: string }) => d.field).sort()).toEqual(['currentJobId', 'skillIds', 'targetJobId']);
  expect(await getProfile(mayaId)).toEqual({ currentJobId: null, skillIds: ['python'], targetJobId: 'ai-engineer' });
  expect(await getProfile(new ObjectId().toHexString())).toBeNull();
  expect(await getProfile('not-an-id')).toBeNull();
});

test('createPlan answers "generating"; generatePlan fills in tasks from the skill gap', async () => {
  const created = await createPlan(mayaId, { targetJobId: 'ai-engineer', timeframeWeeks: 4 });
  expect(created).toMatchObject({ status: 'generating', tasks: [], error: null, title: 'Plan for AI Engineer', progress: { total: 0, done: 0, percent: 0 } });

  const ready = await generatePlan(created.id);
  expect(ready?.status).toBe('ready');
  // Maya has no skills: python (a prerequisite) first, then pytorch.
  expect(ready?.tasks.map((t) => t.skillId)).toEqual(['python', 'pytorch']);
  expect(ready?.progress).toEqual({ total: 2, done: 0, percent: 0 });

  // Someone who already knows Python only gets PyTorch.
  await saveProfile(leoId, { skillIds: ['python'], targetJobId: 'ai-engineer' });
  const leoPlan = await generatePlan((await createPlan(leoId, { targetJobId: 'ai-engineer', timeframeWeeks: 4 })).id);
  expect(leoPlan?.tasks.map((t) => t.skillId)).toEqual(['pytorch']);
});

test('createPlan rejects a bad timeframe or unknown job', async () => {
  for (const timeframeWeeks of [0, 53, 2.5, '4' as unknown as number]) {
    await expect(createPlan(mayaId, { targetJobId: 'ai-engineer', timeframeWeeks })).rejects.toBeInstanceOf(ValidationError);
  }
  await expect(createPlan(mayaId, { targetJobId: 'ghost', timeframeWeeks: 4 })).rejects.toBeInstanceOf(ValidationError);
  expect(await plansCollection().countDocuments()).toBe(0);
});

test('a plan deleted while generating is not resurrected', async () => {
  const created = await createPlan(mayaId, { targetJobId: 'ai-engineer', timeframeWeeks: 4 });
  expect(await deletePlan(mayaId, created.id)).toBe(true);
  expect(await generatePlan(created.id)).toBeNull();
  expect(await plansCollection().countDocuments()).toBe(0);
});

test('generation failure marks the plan failed with a safe message', async () => {
  const created = await createPlan(mayaId, { targetJobId: 'ai-engineer', timeframeWeeks: 4 });
  await jobsCollection().deleteOne({ _id: 'ai-engineer' });
  const failed = await generatePlan(created.id);
  expect(failed).toMatchObject({ status: 'failed', tasks: [], progress: { total: 0, percent: 0 } });
  expect(failed?.error).toMatch(/could not generate/i);
});

test('progress follows task updates and is read live', async () => {
  const plan = (await generatePlan((await createPlan(mayaId, { targetJobId: 'ai-engineer', timeframeWeeks: 4 })).id))!;

  const first = await updateTaskStatus(mayaId, plan.id, 'task-1', 'done');
  expect(first).toMatchObject({ planId: plan.id, task: { id: 'task-1', status: 'done' }, progress: { total: 2, done: 1, percent: 50 } });
  expect((await getPlan(mayaId, plan.id))?.progress.percent).toBe(50);
  expect((await listPlans(mayaId))[0].progress).toEqual({ total: 2, done: 1, percent: 50 });

  // Any transition is allowed, including done -> todo.
  expect((await updateTaskStatus(mayaId, plan.id, 'task-1', 'todo'))?.progress.percent).toBe(0);
  await updateTaskStatus(mayaId, plan.id, 'task-1', 'done');
  expect((await updateTaskStatus(mayaId, plan.id, 'task-2', 'done'))?.progress).toEqual({ total: 2, done: 2, percent: 100 });

  await expect(updateTaskStatus(mayaId, plan.id, 'task-1', 'finished' as never)).rejects.toBeInstanceOf(ValidationError);
});

test("someone else's plan or task looks like it does not exist", async () => {
  const plan = (await generatePlan((await createPlan(mayaId, { targetJobId: 'ai-engineer', timeframeWeeks: 4 })).id))!;
  expect(await getPlan(leoId, plan.id)).toBeNull();
  expect(await updateTaskStatus(leoId, plan.id, 'task-1', 'done')).toBeNull();
  expect(await deletePlan(leoId, plan.id)).toBe(false);
  expect(await listPlans(leoId)).toEqual([]);
  expect(await updateTaskStatus(mayaId, plan.id, 'task-99', 'done')).toBeNull();
  expect(await getPlan(mayaId, 'bad-id')).toBeNull();
  expect((await getPlan(mayaId, plan.id))?.tasks.every((t) => t.status === 'todo')).toBe(true);
});
