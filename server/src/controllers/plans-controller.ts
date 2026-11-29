import type { Request, Response } from 'express';
import { ValidationError, type FieldProblem } from '../db/errors.js';
import {
  createPlan,
  deletePlan,
  generatePlan,
  getPlan,
  listPlans,
  updateTaskStatus
} from '../db/plans-repository.js';
import { ApiError } from '../middleware/error-handler.js';
import { readBody } from '../middleware/validate.js';
import { emitPlanFailed, emitPlanReady, emitProgressUpdated } from '../realtime/events.js';
import type { LearningTaskStatus } from '../types/study-plan.js';

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found');

// POST /api/plans -- saves a "generating" plan, answers 202 at once, and
// builds the plan in the background.
export async function startPlan(req: Request, res: Response): Promise<void> {
  const body = readBody(req.body, ['targetJobId', 'timeframeWeeks']);
  const problems: FieldProblem[] = [];
  if (typeof body.targetJobId !== 'string') {
    problems.push({ field: 'targetJobId', message: 'Must be a job id' });
  }
  if (typeof body.timeframeWeeks !== 'number') {
    problems.push({ field: 'timeframeWeeks', message: 'Must be an integer from 1 to 52' });
  }
  if (problems.length > 0) throw new ValidationError(problems);

  const userId = req.auth!.userId;
  const plan = await createPlan(userId, {
    targetJobId: body.targetJobId as string,
    timeframeWeeks: body.timeframeWeeks as number
  });
  res.status(202).json({ plan });

  // After the response. generatePlan never throws for bad data (it marks the
  // plan failed); a null result means the plan was deleted, so no event is sent.
  void generatePlan(plan.id)
    .then((done) => {
      if (!done) return;
      if (done.status === 'ready') emitPlanReady(userId, { planId: done.id });
      else emitPlanFailed(userId, { planId: done.id, error: done.error ?? 'Plan generation failed' });
    })
    .catch((err) => console.error('Plan generation crashed', err));
}

export async function readPlans(req: Request, res: Response): Promise<void> {
  res.json({ plans: await listPlans(req.auth!.userId) });
}

export async function readPlan(req: Request, res: Response): Promise<void> {
  const plan = await getPlan(req.auth!.userId, String(req.params.planId));
  if (!plan) throw notFound();
  res.json({ plan });
}

export async function removePlan(req: Request, res: Response): Promise<void> {
  if (!(await deletePlan(req.auth!.userId, String(req.params.planId)))) throw notFound();
  res.status(204).end();
}

// PATCH /api/plans/:planId/tasks/:taskId -- only `status` may be sent.
export async function patchTask(req: Request, res: Response): Promise<void> {
  const userId = req.auth!.userId;
  const planId = String(req.params.planId);
  const taskId = String(req.params.taskId);
  // Ownership (404) is checked before the body (400): a bad body must not
  // reveal that someone else's plan exists.
  const plan = await getPlan(userId, planId);
  if (!plan || !plan.tasks.some((t) => t.id === taskId)) throw notFound();

  const body = readBody(req.body, ['status']);
  if (!('status' in body)) {
    throw new ValidationError([{ field: 'body', message: 'Send at least one field' }]);
  }
  // updateTaskStatus rejects anything but todo / in_progress / done.
  const result = await updateTaskStatus(userId, planId, taskId, body.status as LearningTaskStatus);
  if (!result) throw notFound();
  emitProgressUpdated(userId, {
    planId,
    taskId,
    status: result.task.status,
    progress: result.progress
  });
  res.json({ task: result.task, progress: result.progress });
}
