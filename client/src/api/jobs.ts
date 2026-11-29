// Calls to the server's /api/jobs endpoints. These types mirror
// server/src/types/job.ts -- keep the two in step.
import { api } from './http.ts';

export interface JobSkill {
  id: string;
  name: string;
}

export interface Job {
  id: string;
  title: string;
  industry: string;
  description: string;
  skills: JobSkill[];
}

export interface SkillGap {
  have: JobSkill[];
  missing: JobSkill[];
}

/** GET /api/jobs (public). */
export async function fetchJobs(): Promise<Job[]> {
  return (await api<{ jobs: Job[] }>('GET', '/jobs')).jobs;
}

/** GET /api/jobs/:jobId/gap (job seekers). */
export function fetchGap(jobId: string): Promise<SkillGap> {
  return api('GET', `/jobs/${encodeURIComponent(jobId)}/gap`);
}
