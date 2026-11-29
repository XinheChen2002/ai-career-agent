import { ObjectId } from 'mongodb';
import type { Profile } from '../types/user.js';
import { skillsCollection, usersCollection } from './collections.js';
import { ValidationError, type FieldProblem } from './errors.js';
import { jobsCollection } from './jobs-repository.js';

export interface ProfileInput {
  skillIds: string[];
  targetJobId: string;
  /** Missing or null clears it: PUT replaces the whole profile. */
  currentJobId?: string | null;
}

/** 24-hex string -> ObjectId, or null when malformed (callers treat that as "not found"). */
export function parseObjectId(id: string): ObjectId | null {
  return /^[0-9a-f]{24}$/.test(id) ? new ObjectId(id) : null;
}

/** The user's profile, or null if there is no such user. A new account gets empty values. */
export async function getProfile(userId: string): Promise<Profile | null> {
  const _id = parseObjectId(userId);
  if (!_id) return null;
  const user = await usersCollection().findOne({ _id });
  if (!user) return null;
  return {
    currentJobId: user.currentJobId ?? null,
    skillIds: user.skillIds ?? [],
    targetJobId: user.targetJobId ?? null
  };
}

/**
 * Replaces the whole profile (PUT semantics). Every id is checked against the
 * database first; nothing is saved if any problem is found.
 * Returns null if there is no such user.
 */
export async function saveProfile(userId: string, input: ProfileInput): Promise<Profile | null> {
  const _id = parseObjectId(userId);
  if (!_id || !(await usersCollection().findOne({ _id }, { projection: { _id: 1 } }))) return null;

  const problems: FieldProblem[] = [];
  // Duplicates are dropped, keeping the first one's position.
  const skillIds = [...new Set(input.skillIds)];
  if (skillIds.length > 100) {
    problems.push({ field: 'skillIds', message: 'At most 100 skills' });
  } else if (skillIds.length > 0) {
    const found = await skillsCollection().find({ _id: { $in: skillIds } }, { projection: { _id: 1 } }).toArray();
    const known = new Set(found.map((s) => s._id));
    for (const id of skillIds) {
      if (!known.has(id)) problems.push({ field: 'skillIds', message: `No such skill: ${id}` });
    }
  }

  const currentJobId = input.currentJobId ?? null;
  for (const [field, id] of [['targetJobId', input.targetJobId], ['currentJobId', currentJobId]] as const) {
    if (id !== null && !(await jobsCollection().findOne({ _id: id }, { projection: { _id: 1 } }))) {
      problems.push({ field, message: `No such job: ${id}` });
    }
  }
  if (problems.length > 0) throw new ValidationError(problems);

  const profile: Profile = { currentJobId, skillIds, targetJobId: input.targetJobId };
  await usersCollection().updateOne({ _id }, { $set: profile });
  return profile;
}
