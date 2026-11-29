import type { ObjectId } from 'mongodb';

// Generation state of a plan. Only the server changes it.
export type StudyPlanStatus = 'generating' | 'ready' | 'failed';
export type LearningTaskStatus = 'todo' | 'in_progress' | 'done';

// One step of a study plan. Learning tasks are embedded in their plan rather
// than stored in a collection of their own: they are always read and updated
// together with the plan they belong to.
export interface LearningTask {
  /** Unique within its plan, e.g. "task-1". */
  id: string;
  title: string;
  /** The skill this task teaches: an `_id` in the `skills` collection. */
  skillId: string;
  /** Which week of the plan the task is scheduled for, 1..timeframeWeeks. */
  week: number;
  status: LearningTaskStatus;
}

/** Completion is derived from the tasks, never stored (docs/endpoints.md, section 4). */
export interface Progress {
  total: number;
  done: number;
  percent: number;
}

// Stored in the `plans` collection. A user can have several plans;
// `userId` is indexed so one user's plans can be listed quickly.
export interface StudyPlanDocument {
  _id: ObjectId;
  /** Owner: an `_id` in the `users` collection. */
  userId: ObjectId;
  /** Target job: an `_id` in the `jobs` collection. */
  targetJobId: string;
  title: string;
  status: StudyPlanStatus;
  /** A message safe to show the user when status is "failed"; otherwise null. */
  error: string | null;
  /** How many weeks the plan spans, 1..52. Fixed at creation. */
  timeframeWeeks: number;
  /** `[]` while generating or failed. */
  tasks: LearningTask[];
  createdAt: Date;
  updatedAt: Date;
}
