// Reviewed mapping from O*NET to our own jobs and skills. Edit this file by
// hand: the publish dry-run only follows what is written here.

export interface OnetJobMapping {
  /** Internal job `_id` (slug). If a job with this id exists it is matched; otherwise it would be created. */
  jobId: string;
  /** Used only when the job is created. Matched jobs keep their own industry. */
  industry: string;
}

export const onetJobMapping: Record<string, OnetJobMapping> = {
  '17-2051.00': { jobId: 'civil-engineer', industry: 'Civil Engineering' },
  '13-2011.00': { jobId: 'accountant-auditor', industry: 'Accounting & Finance' },
  '29-1141.00': { jobId: 'registered-nurse', industry: 'Healthcare' },
  '15-1252.00': { jobId: 'software-developer', industry: 'Software' },
  // Already in the seed data under this id: matched, not created.
  '15-2051.00': { jobId: 'data-scientist', industry: 'Data' }
};

/**
 * O*NET skill element id -> existing internal skill `_id`, for skills a human
 * confirmed to be the same concept. Empty on purpose: the O*NET general skills
 * (e.g. "Mathematics") are broader than our AI skills (e.g. "statistics"), and
 * matching by name alone would merge different concepts.
 */
export const onetSkillMatches: Record<string, string> = {};
