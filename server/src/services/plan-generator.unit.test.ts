import { expect, test } from 'vitest';
import { computeProgress, generateTasks, type PlanSkill } from './plan-generator.js';

const skills: PlanSkill[] = [
  { id: 'python', name: 'Python', prerequisiteIds: [], estimatedHours: 40 },
  { id: 'rest-apis', name: 'REST APIs', prerequisiteIds: ['python'], estimatedHours: 20 },
  { id: 'pytorch', name: 'PyTorch', prerequisiteIds: ['python'], estimatedHours: 40 }
];

test('skips skills the user has and puts prerequisites first', () => {
  const tasks = generateTasks({
    requiredSkillIds: ['pytorch', 'rest-apis'],
    userSkillIds: [],
    skills,
    timeframeWeeks: 8
  });
  // python is not listed by the job but pytorch needs it.
  expect(tasks.map((t) => t.skillId)).toEqual(['python', 'pytorch', 'rest-apis']);
  expect(tasks.map((t) => t.id)).toEqual(['task-1', 'task-2', 'task-3']);
  expect(tasks.every((t) => t.status === 'todo')).toBe(true);

  const withPython = generateTasks({
    requiredSkillIds: ['pytorch'],
    userSkillIds: ['python'],
    skills,
    timeframeWeeks: 8
  });
  expect(withPython.map((t) => t.skillId)).toEqual(['pytorch']);
});

test('weeks are non-decreasing and stay inside the timeframe', () => {
  const tasks = generateTasks({
    requiredSkillIds: ['pytorch', 'rest-apis'],
    userSkillIds: [],
    skills,
    timeframeWeeks: 5
  });
  expect(tasks[0].week).toBe(1);
  for (let i = 1; i < tasks.length; i++) expect(tasks[i].week).toBeGreaterThanOrEqual(tasks[i - 1].week);
  for (const t of tasks) {
    expect(t.week).toBeGreaterThanOrEqual(1);
    expect(t.week).toBeLessThanOrEqual(5);
  }
  expect(generateTasks({ requiredSkillIds: ['pytorch', 'rest-apis'], userSkillIds: [], skills, timeframeWeeks: 1 }).map((t) => t.week)).toEqual([1, 1, 1]);
});

test('no gap gives no tasks', () => {
  expect(generateTasks({ requiredSkillIds: ['python'], userSkillIds: ['python'], skills, timeframeWeeks: 4 })).toEqual([]);
});

test('progress is derived from task statuses', () => {
  expect(computeProgress([])).toEqual({ total: 0, done: 0, percent: 0 });
  expect(computeProgress([{ status: 'done' }, { status: 'todo' }, { status: 'in_progress' }, { status: 'done' }])).toEqual({ total: 4, done: 2, percent: 50 });
  expect(computeProgress([{ status: 'done' }, { status: 'todo' }, { status: 'todo' }])).toEqual({ total: 3, done: 1, percent: 33 });
});
