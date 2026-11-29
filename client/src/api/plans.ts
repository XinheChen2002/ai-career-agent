import { api } from './http.ts';

// Mirrors server/src/types/study-plan.ts and the shapes in docs/endpoints.md.
export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type PlanStatus = 'generating' | 'ready' | 'failed';

export interface LearningTask {
  id: string;
  title: string;
  skillId: string;
  week: number;
  status: TaskStatus;
}
export interface Progress {
  total: number;
  done: number;
  percent: number;
}
export interface PlanSummary {
  id: string;
  targetJobId: string;
  title: string;
  status: PlanStatus;
  error: string | null;
  timeframeWeeks: number;
  progress: Progress;
  createdAt: string;
  updatedAt: string;
}
export interface Plan extends PlanSummary {
  tasks: LearningTask[];
}

export async function fetchPlans(): Promise<PlanSummary[]> {
  return (await api<{ plans: PlanSummary[] }>('GET', '/plans')).plans;
}
export async function fetchPlan(planId: string): Promise<Plan> {
  return (await api<{ plan: Plan }>('GET', `/plans/${planId}`)).plan;
}
/** Answers at once with a "generating" plan; plan:ready / plan:failed arrive later over the socket. */
export async function createPlan(targetJobId: string, timeframeWeeks: number): Promise<Plan> {
  return (await api<{ plan: Plan }>('POST', '/plans', { targetJobId, timeframeWeeks })).plan;
}
export function deletePlan(planId: string): Promise<void> {
  return api('DELETE', `/plans/${planId}`);
}
export function updateTask(planId: string, taskId: string, status: TaskStatus): Promise<{ task: LearningTask; progress: Progress }> {
  return api('PATCH', `/plans/${planId}/tasks/${taskId}`, { status });
}
