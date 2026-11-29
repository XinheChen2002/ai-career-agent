import { Router } from 'express';
import { readProfile, replaceProfile } from '../controllers/profile-controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

// Mounted at /api/profile. Job seekers only: an admin has no profile.
export const profileRouter = Router();
profileRouter.use(requireAuth, requireRole('jobseeker'));
profileRouter.get('/', readProfile);
profileRouter.put('/', replaceProfile);
