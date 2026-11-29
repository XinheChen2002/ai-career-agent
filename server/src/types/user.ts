import type { ObjectId } from 'mongodb';

export type UserRole = 'jobseeker' | 'admin';

// Stored in the `users` collection. `email` has a unique index.
export interface UserDocument {
  _id: ObjectId;
  email: string;
  /** bcrypt hash. The plain password is never stored. */
  passwordHash: string;
  name: string;
  role: UserRole;
  // The profile (docs/endpoints.md, "Profile"). It lives on the user document;
  // a new account has the empty values below until the first PUT /api/profile.
  /** The job the user has today: an `_id` in `jobs`, or null. */
  currentJobId: string | null;
  /** The job the user aims at: an `_id` in `jobs`, or null until the first save. */
  targetJobId: string | null;
  /** Skills the user already has: `_id`s in the `skills` collection. */
  skillIds: string[];
  createdAt: Date;
}

/** The part of a user the API calls the profile (docs/endpoints.md, "Shapes"). */
export type Profile = Pick<UserDocument, 'currentJobId' | 'skillIds' | 'targetJobId'>;
