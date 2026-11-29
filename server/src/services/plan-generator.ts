// Pure functions that build a study plan and measure its progress.
// They read and write nothing, so the repository layer can call them and the
// unit tests can check them without a database.

import type { LearningTask, Progress } from '../types/study-plan.js';

export interface PlanSkill {
  id: string;
  name: string;
  prerequisiteIds: string[];
  /** Absent means unknown; DEFAULT_HOURS is used so the skill still gets a share of the weeks. */
  estimatedHours?: number;
}

const DEFAULT_HOURS = 20;

/**
 * Builds the learning tasks that take someone from what they know to a job.
 *
 * - The gap is the job's required skills minus the skills the user has.
 * - Prerequisites the user lacks are added too, even if the job doesn't list them.
 * - Tasks are ordered so a skill always comes after its prerequisites.
 * - Weeks are spread by estimated hours: a 40-hour skill gets more of the
 *   timeline than a 10-hour one. Every week is within 1..timeframeWeeks.
 */
export function generateTasks(input: {
  requiredSkillIds: string[];
  userSkillIds: string[];
  skills: PlanSkill[];
  timeframeWeeks: number;
}): LearningTask[] {
  const catalog = new Map(input.skills.map((s) => [s.id, s]));
  const have = new Set(input.userSkillIds);
  const ordered: PlanSkill[] = [];
  const placed = new Set<string>();

  // Depth-first: visit prerequisites before the skill itself. `placed` also
  // stops an (invalid) prerequisite loop from recursing forever.
  function visit(id: string): void {
    const skill = catalog.get(id);
    if (!skill || have.has(id) || placed.has(id)) return;
    placed.add(id);
    for (const prerequisiteId of skill.prerequisiteIds) visit(prerequisiteId);
    ordered.push(skill);
  }
  for (const id of input.requiredSkillIds) visit(id);

  const hours = ordered.map((s) => s.estimatedHours ?? DEFAULT_HOURS);
  const totalHours = hours.reduce((sum, h) => sum + h, 0);
  let before = 0;
  return ordered.map((skill, index) => {
    // A task starts in the week its first hour falls into.
    const week = Math.min(
      input.timeframeWeeks,
      Math.floor((before / totalHours) * input.timeframeWeeks) + 1
    );
    before += hours[index];
    return {
      id: `task-${index + 1}`,
      title: `Learn ${skill.name}`,
      skillId: skill.id,
      week,
      status: 'todo'
    };
  });
}

/** done / total of the tasks, as stored right now. `percent` is 0 when there are no tasks. */
export function computeProgress(tasks: Pick<LearningTask, 'status'>[]): Progress {
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === 'done').length;
  return { total, done, percent: total === 0 ? 0 : Math.round((100 * done) / total) };
}
