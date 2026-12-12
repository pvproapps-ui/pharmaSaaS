import { Router } from 'express';
import { idempotent } from '../middleware/idempotency.middleware';
import {
  parseNote, createPendingSale, getPendingSales, getPendingCount, updatePendingSale,
  confirmPendingSale, confirmAllPendingSales, discardPendingSale,
} from '../controllers/pendingSale.controller';
import { authenticate, authorize, requireBranch, ADMIN_ROLES } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { parseNoteSchema, pendingSaleSchema, pendingSaleUpdateSchema, confirmPendingSchema } from '../schemas';

const router = Router();

// Quick sale notes are a branch-admin tool
router.use(authenticate, requireBranch, authorize(...ADMIN_ROLES));

router.post('/parse', validate(parseNoteSchema), parseNote);
router.get('/', getPendingSales);
router.get('/count', getPendingCount);
router.post('/', idempotent('pending-sale'), validate(pendingSaleSchema), createPendingSale);
router.post('/confirm-all', validate(confirmPendingSchema), confirmAllPendingSales);
router.put('/:id', validate(pendingSaleUpdateSchema), updatePendingSale);
router.post('/:id/confirm', validate(confirmPendingSchema), confirmPendingSale);
router.post('/:id/discard', discardPendingSale);

export default router;
