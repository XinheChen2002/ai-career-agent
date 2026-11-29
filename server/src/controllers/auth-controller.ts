import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { jwtExpiresIn, jwtSecret } from '../config.js';
import { usersCollection } from '../db/collections.js';
import { ValidationError, type FieldProblem } from '../db/errors.js';
import { parseObjectId } from '../db/profile-repository.js';
import { ApiError } from '../middleware/error-handler.js';
import { readBody, readString } from '../middleware/validate.js';
import type { UserDocument } from '../types/user.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The same shape for register, log-in and /me (docs/endpoints.md, "Account responses").
function publicUser(user: UserDocument) {
  return { id: user._id.toHexString(), name: user.name, email: user.email, role: user.role };
}
function accountResponse(user: UserDocument) {
  const token = jwt.sign({ role: user.role }, jwtSecret, {
    subject: user._id.toHexString(),
    expiresIn: jwtExpiresIn
  });
  return { token, user: publicUser(user) };
}

export async function register(req: Request, res: Response): Promise<void> {
  const body = readBody(req.body, ['name', 'email', 'password']);
  const problems: FieldProblem[] = [];
  const name = readString(body, 'name', 100, problems);
  const email = readString(body, 'email', 254, problems).toLowerCase();
  if (typeof body.email === 'string' && !EMAIL.test(email)) {
    problems.push({ field: 'email', message: 'Must be a valid email address' });
  }
  // Passwords are never trimmed.
  const password = readString(body, 'password', 72, problems, { trim: false, min: 8 });
  if (problems.length > 0) throw new ValidationError(problems);

  const user: UserDocument = {
    _id: new ObjectId(),
    email,
    passwordHash: await bcrypt.hash(password, 10),
    name,
    role: 'jobseeker',
    currentJobId: null,
    targetJobId: null,
    skillIds: [],
    createdAt: new Date()
  };
  try {
    await usersCollection().insertOne(user);
  } catch (err) {
    // The unique index on email is the real guard against two simultaneous sign-ups.
    if ((err as { code?: number }).code === 11000) {
      throw new ApiError(409, 'CONFLICT', 'That email is already registered');
    }
    throw err;
  }
  res.status(201).json(accountResponse(user));
}

export async function login(req: Request, res: Response): Promise<void> {
  const body = readBody(req.body, ['email', 'password']);
  const problems: FieldProblem[] = [];
  const email = readString(body, 'email', 254, problems).toLowerCase();
  const password = readString(body, 'password', 72, problems, { trim: false });
  if (problems.length > 0) throw new ValidationError(problems);

  const user = await usersCollection().findOne({ email });
  // One answer for "no such email" and "wrong password".
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  res.json(accountResponse(user));
}

export async function me(req: Request, res: Response): Promise<void> {
  const _id = parseObjectId(req.auth!.userId);
  const user = _id && (await usersCollection().findOne({ _id }));
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Log in to continue');
  res.json({ user: publicUser(user) });
}
