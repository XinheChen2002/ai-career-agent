import { Router } from 'express';
import { patchTask, readPlan, readPlans, removePlan, startPlan } from '../controllers/plans-controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

// Mounted at /api/plans. Job seekers only; each plan is visible to its owner alone.
export const plansRouter = Router();
plansRouter.use(requireAuth, requireRole('jobseeker'));
plansRouter.post('/', startPlan);
plansRouter.get('/', readPlans);
plansRouter.get('/:planId', readPlan);
plansRouter.delete('/:planId', removePlan);
plansRouter.patch('/:planId/tasks/:taskId', patchTask);
