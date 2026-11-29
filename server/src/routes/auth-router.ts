import { Router } from 'express';
import { login, me, register } from '../controllers/auth-controller.js';
import { requireAuth } from '../middleware/auth.js';

// Mounted at /api/auth.
export const authRouter = Router();
authRouter.post('/register', register);
authRouter.post('/login', login);
authRouter.get('/me', requireAuth, me);
