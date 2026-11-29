import type { Request, Response } from 'express';
import { ValidationError, type FieldProblem } from '../db/errors.js';
import { jobsCollection } from '../db/jobs-repository.js';
import { getProfile, saveProfile } from '../db/profile-repository.js';
import { ApiError } from '../middleware/error-handler.js';
import { readBody } from '../middleware/validate.js';

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found');

// GET /api/profile
export async function readProfile(req: Request, res: Response): Promise<void> {
  const profile = await getProfile(req.auth!.userId);
  if (!profile) throw notFound();
  res.json({ profile });
}

// PUT /api/profile -- replaces the whole profile (docs/endpoints.md, "PUT").
export async function replaceProfile(req: Request, res: Response): Promise<void> {
  const body = readBody(req.body, ['skillIds', 'targetJobId', 'currentJobId']);
  const problems: FieldProblem[] = [];
  const { skillIds, targetJobId, currentJobId } = body;
  if (!Array.isArray(skillIds) || skillIds.some((id) => typeof id !== 'string')) {
    problems.push({ field: 'skillIds', message: 'Must be an array of skill ids' });
  }
  if (typeof targetJobId !== 'string') {
    problems.push({ field: 'targetJobId', message: 'Must be a job id' });
  }
  if (currentJobId !== undefined && currentJobId !== null && typeof currentJobId !== 'string') {
    problems.push({ field: 'currentJobId', message: 'Must be a job id or null' });
  }
  if (problems.length > 0) throw new ValidationError(problems);

  const profile = await saveProfile(req.auth!.userId, {
    skillIds: skillIds as string[],
    targetJobId: targetJobId as string,
    currentJobId: currentJobId as string | null | undefined
  });
  if (!profile) throw notFound();
  res.json({ profile });
}

// GET /api/jobs/:jobId/gap -- the job's required skills split by what the caller has.
export async function readGap(req: Request, res: Response): Promise<void> {
  const [job, profile] = await Promise.all([
    jobsCollection().findOne({ _id: String(req.params.jobId) }),
    getProfile(req.auth!.userId)
  ]);
  if (!job || !profile) throw notFound();
  const owned = new Set(profile.skillIds);
  res.json({
    have: job.skills.filter((s) => owned.has(s.id)),
    missing: job.skills.filter((s) => !owned.has(s.id))
  });
}
