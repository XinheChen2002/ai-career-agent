import { Router } from 'express';
import { listJobs } from '../controllers/jobs-controller.js';
import { readGap } from '../controllers/profile-controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

// Mounted at /api/jobs, so '/' here is GET /api/jobs.
export const jobsRouter = Router();

jobsRouter.get('/', listJobs);
jobsRouter.get('/:jobId/gap', requireAuth, requireRole('jobseeker'), readGap);
