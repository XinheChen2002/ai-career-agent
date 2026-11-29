import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { io as connect, type Socket } from 'socket.io-client';
import { app } from '../app.js';
import { ensureIndexes, plansCollection, skillsCollection, usersCollection } from '../db/collections.js';
import { closeDb, connectDb } from '../db/db.js';
import { jobsCollection } from '../db/jobs-repository.js';
import { attachSocketServer } from '../realtime/socket.js';
import { setSocketServer } from '../realtime/events.js';

// HTTP + Socket.IO against an in-memory MongoDB: log in, save a profile,
// request a plan, get told when it is ready, and watch progress change.
let mongod: MongoMemoryServer;
let httpServer: HttpServer;
let url: string;
const sockets: Socket[] = [];

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDb(mongod.getUri(), 'test');
  await ensureIndexes();
  httpServer = createServer(app);
  attachSocketServer(httpServer);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});
afterAll(async () => {
  sockets.forEach((s) => s.close());
  setSocketServer(null);
  await new Promise((resolve) => httpServer.close(resolve));
  await closeDb();
  await mongod.stop();
});
beforeEach(async () => {
  await Promise.all([skillsCollection(), jobsCollection(), usersCollection(), plansCollection()].map((c) => c.deleteMany({})));
  await skillsCollection().insertMany([
    { _id: 'python', name: 'Python', prerequisiteIds: [], estimatedHours: 40 },
    { _id: 'pytorch', name: 'PyTorch', prerequisiteIds: ['python'], estimatedHours: 40 }
  ]);
  await jobsCollection().insertOne({
    _id: 'ai-engineer', title: 'AI Engineer', industry: 'AI', description: 'd',
    skills: [{ id: 'python', name: 'Python' }, { id: 'pytorch', name: 'PyTorch' }]
  });
});

async function register(email: string) {
  const res = await request(app).post('/api/auth/register').send({ name: 'Test', email, password: 'password123' });
  expect(res.status).toBe(201);
  return { token: res.body.token as string, id: res.body.user.id as string };
}
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

function listen(token: string, events: string[]): { socket: Socket; received: Promise<Record<string, unknown>>[] } {
  const socket = connect(url, { auth: { token }, transports: ['websocket'] });
  sockets.push(socket);
  const received = events.map((e) => new Promise<Record<string, unknown>>((resolve) => socket.once(e, resolve)));
  return { socket, received };
}
const connected = (s: Socket) => new Promise<void>((resolve) => s.once('connect', () => resolve()));

test('register, log in, and a bad token is 401', async () => {
  const { token } = await register('A@Example.com');
  expect((await request(app).post('/api/auth/register').send({ name: 'x', email: 'a@example.com', password: 'password123' })).status).toBe(409);
  const login = await request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'password123' });
  expect(login.status).toBe(200);
  expect(login.body.user).toMatchObject({ email: 'a@example.com', role: 'jobseeker' });
  expect((await request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'wrong-pass' })).body.error.code).toBe('INVALID_CREDENTIALS');
  expect((await request(app).get('/api/auth/me').set(bearer(token))).status).toBe(200);
  expect((await request(app).get('/api/profile')).body.error.code).toBe('UNAUTHENTICATED');
  expect((await request(app).get('/api/profile').set(bearer('junk'))).status).toBe(401);
  const bad = await request(app).post('/api/auth/register').send({ name: 'x', email: 'a@b.co', password: 'password123', role: 'admin' });
  expect(bad.body.error).toMatchObject({ code: 'VALIDATION_ERROR', details: [{ field: 'role', message: 'Unknown field' }] });
});

test('profile: new account is empty, PUT replaces it, bad input is a 400, gap splits skills', async () => {
  const { token } = await register('p@example.com');
  expect((await request(app).get('/api/profile').set(bearer(token))).body).toEqual({
    profile: { currentJobId: null, skillIds: [], targetJobId: null }
  });
  expect((await request(app).put('/api/profile').set(bearer(token)).send({ skillIds: [] })).status).toBe(400);
  expect((await request(app).put('/api/profile').set(bearer(token)).send({ skillIds: ['nope'], targetJobId: 'ai-engineer' })).body.error.details[0].message).toBe('No such skill: nope');
  const put = await request(app).put('/api/profile').set(bearer(token)).send({ skillIds: ['python'], targetJobId: 'ai-engineer' });
  expect(put.body.profile).toEqual({ currentJobId: null, skillIds: ['python'], targetJobId: 'ai-engineer' });

  const gap = await request(app).get('/api/jobs/ai-engineer/gap').set(bearer(token));
  expect(gap.body).toEqual({ have: [{ id: 'python', name: 'Python' }], missing: [{ id: 'pytorch', name: 'PyTorch' }] });
  expect((await request(app).get('/api/jobs/ghost/gap').set(bearer(token))).status).toBe(404);
});

test('an admin gets 403 on profile and plans', async () => {
  const { token, id } = await register('admin@example.com');
  const { ObjectId } = await import('mongodb');
  await usersCollection().updateOne({ _id: new ObjectId(id) }, { $set: { role: 'admin' } });
  const login = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'password123' });
  const adminToken = login.body.token;
  expect(token).not.toBe(adminToken);
  for (const res of [
    await request(app).get('/api/profile').set(bearer(adminToken)),
    await request(app).get('/api/plans').set(bearer(adminToken)),
    await request(app).get('/api/jobs/ai-engineer/gap').set(bearer(adminToken))
  ]) {
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  }
});

test('plan flow: 202, plan:ready pushed, progress:updated pushed to the owner only', async () => {
  const owner = await register('o@example.com');
  const other = await register('x@example.com');
  const mine = listen(owner.token, ['plan:ready', 'progress:updated']);
  const theirs = listen(other.token, ['plan:ready']);
  let leaked = false;
  theirs.socket.on('plan:ready', () => (leaked = true));
  theirs.socket.on('progress:updated', () => (leaked = true));
  await Promise.all([connected(mine.socket), connected(theirs.socket)]);

  const created = await request(app).post('/api/plans').set(bearer(owner.token)).send({ targetJobId: 'ai-engineer', timeframeWeeks: 4 });
  expect(created.status).toBe(202);
  expect(created.body.plan).toMatchObject({ status: 'generating', tasks: [] });
  const planId = created.body.plan.id as string;

  expect(await mine.received[0]).toEqual({ planId });
  const plan = (await request(app).get(`/api/plans/${planId}`).set(bearer(owner.token))).body.plan;
  expect(plan.status).toBe('ready');
  expect(plan.tasks.map((t: { skillId: string }) => t.skillId)).toEqual(['python', 'pytorch']);

  const patch = await request(app).patch(`/api/plans/${planId}/tasks/task-1`).set(bearer(owner.token)).send({ status: 'done' });
  expect(patch.status).toBe(200);
  expect(patch.body).toMatchObject({ task: { id: 'task-1', status: 'done' }, progress: { total: 2, done: 1, percent: 50 } });
  expect(await mine.received[1]).toEqual({ planId, taskId: 'task-1', status: 'done', progress: { total: 2, done: 1, percent: 50 } });
  expect((await request(app).get('/api/plans').set(bearer(owner.token))).body.plans[0].progress.percent).toBe(50);

  // Other users: 404 even with a bad body; nothing leaked over the socket.
  expect((await request(app).get(`/api/plans/${planId}`).set(bearer(other.token))).status).toBe(404);
  expect((await request(app).patch(`/api/plans/${planId}/tasks/task-1`).set(bearer(other.token)).send({ nope: 1 })).status).toBe(404);
  expect((await request(app).delete(`/api/plans/${planId}`).set(bearer(other.token))).status).toBe(404);
  expect(leaked).toBe(false);

  // Owner's input checks.
  const bad = (body: unknown) => request(app).patch(`/api/plans/${planId}/tasks/task-1`).set(bearer(owner.token)).send(body as object);
  expect((await bad({ status: 'finished' })).status).toBe(400);
  expect((await bad({ title: 'x' })).status).toBe(400);
  expect((await bad({})).body.error.details[0].message).toBe('Send at least one field');
  expect((await request(app).post('/api/plans').set(bearer(owner.token)).send({ targetJobId: 'ai-engineer', timeframeWeeks: 0 })).status).toBe(400);
  expect((await request(app).post('/api/plans').set(bearer(owner.token)).send({ targetJobId: 'ai-engineer', timeframeWeeks: 4, status: 'ready' })).status).toBe(400);

  expect((await request(app).delete(`/api/plans/${planId}`).set(bearer(owner.token))).status).toBe(204);
  expect((await request(app).get(`/api/plans/${planId}`).set(bearer(owner.token))).status).toBe(404);
});

test('plan:failed is pushed when generation fails; sockets without a token are rejected', async () => {
  const owner = await register('f@example.com');
  const mine = listen(owner.token, ['plan:failed']);
  await connected(mine.socket);
  // The account vanishes but its token is still valid, so the plan is accepted
  // and then fails in the background.
  await usersCollection().deleteMany({});
  const created = await request(app).post('/api/plans').set(bearer(owner.token)).send({ targetJobId: 'ai-engineer', timeframeWeeks: 4 });
  expect(created.status).toBe(202);
  expect(await mine.received[0]).toMatchObject({ planId: created.body.plan.id, error: expect.stringMatching(/could not generate/i) });

  const anon = connect(url, { transports: ['websocket'] });
  sockets.push(anon);
  const err = await new Promise<Error>((resolve) => anon.once('connect_error', resolve));
  expect(err.message).toBe('UNAUTHENTICATED');
});
