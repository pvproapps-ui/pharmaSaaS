import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { listInsights, runInsights, updateInsight, assistantStatus, ask } from '../controllers/insight.controller';
import { authorize, MANAGER_ROLES } from '../middleware/auth.middleware';
import { requireFeature } from '../utils/entitlements';

/** Mounted at /insights — business findings are for managers and admins */
export const insightRouter = Router();
insightRouter.use(authorize(...MANAGER_ROLES), requireFeature('insights'));
insightRouter.get('/', listInsights);
insightRouter.post('/refresh', runInsights);
insightRouter.patch('/:id', updateInsight);

/** Mounted at /assistant — owners and managers; each question is a paid API call, so it is rate limited */
export const assistantRouter = Router();
assistantRouter.use(authorize(...MANAGER_ROLES));
assistantRouter.get('/status', assistantStatus);
assistantRouter.post('/ask', requireFeature('ai_assistant'), rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 40,
  keyGenerator: (req) => (req as unknown as { user?: { userId: string } }).user?.userId ?? 'anon',
  skip: () => process.env.NODE_ENV === 'test',
  message: { success: false, message: 'Too many questions this hour — please try again later' },
}), ask);
