import { expect, test } from 'vitest';
import { buildPlan, onetSkillId } from './onetPlan.js';

const staged = [
  {
    sourceCode: '15-2051.00',
    occupation: { title: 'Data Scientists' },
    skills: [{ id: '2.A.1.e', name: 'Mathematics' }]
  },
  {
    sourceCode: '17-2051.00',
    occupation: { title: 'Civil Engineers' },
    skills: [{ id: '2.A.1.e', name: 'Mathematics' }, { id: '2.B.1.a', name: 'Python' }]
  },
  { sourceCode: '99-9999.00', occupation: { title: 'Unmapped' }, skills: [] }
];

const base = {
  staged,
  jobMapping: {
    '15-2051.00': { jobId: 'data-scientist', industry: 'Data' },
    '17-2051.00': { jobId: 'civil-engineer', industry: 'Civil Engineering' }
  },
  skillMatches: {},
  existingJobs: [{ _id: 'data-scientist' }],
  existingSkills: [{ _id: 'python', name: 'Python' }],
  existingJobSkillIds: new Set<string>()
};

test('onetSkillId makes a stable slug', () => {
  expect(onetSkillId('2.A.1.e')).toBe('onet-2-a-1-e');
});

test('matches an existing job, creates a new one, and reports unmapped codes', () => {
  const plan = buildPlan(base);
  expect(plan.jobs.map((j) => [j.jobId, j.action])).toEqual([
    ['data-scientist', 'update'],
    ['civil-engineer', 'create']
  ]);
  expect(plan.unmappedOccupations).toEqual(['99-9999.00']);
});

test('a skill shared by two jobs is planned once but linked twice', () => {
  const plan = buildPlan(base);
  expect(plan.skills.filter((s) => s.externalId === '2.A.1.e')).toHaveLength(1);
  expect(plan.jobSkills.filter((l) => l.skillId === 'onet-2-a-1-e')).toHaveLength(2);
});

test('flags a new skill with the same name as an existing one instead of merging', () => {
  const plan = buildPlan(base);
  expect(plan.possibleDuplicateSkills).toEqual([
    { newSkillId: 'onet-2-b-1-a', existingSkillId: 'python', name: 'Python' }
  ]);
});

test('already-published data is unchanged', () => {
  const plan = buildPlan({
    ...base,
    existingJobs: [
      { _id: 'data-scientist', externalIds: { onet: '15-2051.00' } },
      { _id: 'civil-engineer', externalIds: { onet: '17-2051.00' } }
    ],
    existingSkills: [
      { _id: 'onet-2-a-1-e', name: 'Mathematics', externalId: '2.A.1.e' },
      { _id: 'onet-2-b-1-a', name: 'Python', externalId: '2.B.1.a' }
    ],
    existingJobSkillIds: new Set([
      'data-scientist:onet-2-a-1-e',
      'civil-engineer:onet-2-a-1-e',
      'civil-engineer:onet-2-b-1-a'
    ])
  });
  const actions = [...plan.jobs, ...plan.skills, ...plan.jobSkills].map((r) => r.action);
  expect(new Set(actions)).toEqual(new Set(['unchanged']));
});
