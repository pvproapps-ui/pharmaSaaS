import { Router } from 'express';
import { getNotifications, markNotificationRead } from '../controllers/notification.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getNotifications);
router.patch('/:id/read', markNotificationRead);

export default router;
