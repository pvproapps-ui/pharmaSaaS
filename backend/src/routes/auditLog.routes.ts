import { Router } from 'express';
import { getAuditLogs } from '../controllers/auditLog.controller';
import { authenticate, authorize } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);

// Only admins and managers can view audit logs
router.get('/', authorize('MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'), getAuditLogs);

export default router;
