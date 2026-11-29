import { ObjectId, type Collection } from 'mongodb';
import { computeProgress, generateTasks } from '../services/plan-generator.js';
import type { LearningTask, LearningTaskStatus, Progress, StudyPlanDocument } from '../types/study-plan.js';
import { plansCollection, skillsCollection, usersCollection } from './collections.js';
import { ValidationError } from './errors.js';
import { jobsCollection } from './jobs-repository.js';
import { parseObjectId } from './profile-repository.js';

// The API shapes (docs/endpoints.md, "Shapes").
export interface PlanSummary {
  id: string;
  targetJobId: string;
  title: string;
  status: StudyPlanDocument['status'];
  error: string | null;
  timeframeWeeks: number;
  progress: Progress;
  createdAt: Date;
  updatedAt: Date;
}
export interface Plan extends PlanSummary {
  tasks: LearningTask[];
}

// Progress is computed from the tasks every time a plan is read. It is never
// stored, so a read always reflects the latest task statuses.
function toSummary(doc: StudyPlanDocument): PlanSummary {
  return {
    id: doc._id.toHexString(),
    targetJobId: doc.targetJobId,
    title: doc.title,
    status: doc.status,
    error: doc.error,
    timeframeWeeks: doc.timeframeWeeks,
    progress: computeProgress(doc.tasks),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
  };
}
const toPlan = (doc: StudyPlanDocument): Plan => ({ ...toSummary(doc), tasks: doc.tasks });

/**
 * Saves a new plan with status "generating" and no tasks. The caller then runs
 * generatePlan() in the background. `userId` comes from the login token.
 */
export async function createPlan(
  userId: string,
  input: { targetJobId: string; timeframeWeeks: number }
): Promise<Plan> {
  const owner = parseObjectId(userId);
  if (!owner) throw new Error(`Invalid user id: ${userId}`);
  if (!Number.isInteger(input.timeframeWeeks) || input.timeframeWeeks < 1 || input.timeframeWeeks > 52) {
    throw new ValidationError([{ field: 'timeframeWeeks', message: 'Must be an integer from 1 to 52' }]);
  }
  const job = await jobsCollection().findOne({ _id: input.targetJobId });
  if (!job) throw new ValidationError([{ field: 'targetJobId', message: `No such job: ${input.targetJobId}` }]);

  const now = new Date();
  const doc: StudyPlanDocument = {
    _id: new ObjectId(),
    userId: owner,
    targetJobId: job._id,
    title: `Plan for ${job.title}`,
    status: 'generating',
    error: null,
    timeframeWeeks: input.timeframeWeeks,
    tasks: [],
    createdAt: now,
    updatedAt: now
  };
  await plansCollection().insertOne(doc);
  return toPlan(doc);
}

/**
 * Fills in a "generating" plan: gap between the owner's skills and the target
 * job, ordered by prerequisites, spread over the timeframe. Sets "ready", or
 * "failed" with a safe message if anything goes wrong.
 *
 * Returns the finished plan, or null if the plan was deleted (or already
 * finished) in the meantime -- then nothing is written and no event should be sent.
 */
export async function generatePlan(planId: string): Promise<Plan | null> {
  const _id = parseObjectId(planId);
  if (!_id) return null;
  const plans: Collection<StudyPlanDocument> = plansCollection();
  const found = await plans.findOne({ _id, status: 'generating' });
  if (!found) return null;
  const plan: StudyPlanDocument = found;

  // Only a still-"generating" plan is updated, so a delete during generation wins.
  async function finish(update: Partial<StudyPlanDocument>): Promise<Plan | null> {
    const done = await plans.findOneAndUpdate(
      { _id: plan._id, status: 'generating' },
      { $set: { ...update, updatedAt: new Date() } },
      { returnDocument: 'after' }
    );
    return done ? toPlan(done) : null;
  }

  try {
    const [user, job, skills] = await Promise.all([
      usersCollection().findOne({ _id: plan.userId }),
      jobsCollection().findOne({ _id: plan.targetJobId }),
      skillsCollection().find().toArray()
    ]);
    if (!user || !job) throw new Error('Owner or target job no longer exists');
    const tasks = generateTasks({
      requiredSkillIds: job.skills.map((s) => s.id),
      userSkillIds: user.skillIds,
      skills: skills.map((s) => ({
        id: s._id,
        name: s.name,
        prerequisiteIds: s.prerequisiteIds,
        estimatedHours: s.estimatedHours
      })),
      timeframeWeeks: plan.timeframeWeeks
    });
    return await finish({ status: 'ready', tasks, error: null });
  } catch (err) {
    console.error('Plan generation failed', err);
    return await finish({ status: 'failed', tasks: [], error: 'We could not generate this plan. Please try again.' });
  }
}

/** The caller's plans, newest first, without tasks. */
export async function listPlans(userId: string): Promise<PlanSummary[]> {
  const owner = parseObjectId(userId);
  if (!owner) return [];
  const docs = await plansCollection().find({ userId: owner }).sort({ createdAt: -1 }).toArray();
  return docs.map(toSummary);
}

/** One plan with its tasks and live progress; null if missing OR owned by someone else. */
export async function getPlan(userId: string, planId: string): Promise<Plan | null> {
  const owner = parseObjectId(userId);
  const _id = parseObjectId(planId);
  if (!owner || !_id) return null;
  const doc = await plansCollection().findOne({ _id, userId: owner });
  return doc ? toPlan(doc) : null;
}

/** Deletes the caller's plan in any status. False if missing or not theirs. */
export async function deletePlan(userId: string, planId: string): Promise<boolean> {
  const owner = parseObjectId(userId);
  const _id = parseObjectId(planId);
  if (!owner || !_id) return false;
  const result = await plansCollection().deleteOne({ _id, userId: owner });
  return result.deletedCount === 1;
}

/**
 * Sets one learning task's status and returns it with the plan's progress,
 * recomputed from the stored tasks (the payload of `progress:updated`).
 * Null if the plan or task is missing or not the caller's.
 */
export async function updateTaskStatus(
  userId: string,
  planId: string,
  taskId: string,
  status: LearningTaskStatus
): Promise<{ planId: string; task: LearningTask; progress: Progress } | null> {
  const owner = parseObjectId(userId);
  const _id = parseObjectId(planId);
  if (!owner || !_id) return null;
  if (!['todo', 'in_progress', 'done'].includes(status)) {
    throw new ValidationError([{ field: 'status', message: 'Must be todo, in_progress or done' }]);
  }
  // One atomic update: the filter checks ownership and that the task exists.
  const doc = await plansCollection().findOneAndUpdate(
    { _id, userId: owner, 'tasks.id': taskId },
    { $set: { 'tasks.$.status': status, updatedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!doc) return null;
  return {
    planId,
    task: doc.tasks.find((t) => t.id === taskId)!,
    progress: computeProgress(doc.tasks)
  };
}
