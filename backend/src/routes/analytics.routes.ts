import { Router } from 'express';
import { getExpiryOverview } from '../controllers/expiry.controller';
import { getPurchasePlan } from '../controllers/planning.controller';
import { currentShift, openShift, closeShift, listShifts, acknowledgeHandover, listHandovers, handoverCandidates } from '../controllers/shift.controller';
import { authorize, MANAGER_ROLES } from '../middleware/auth.middleware';
import { requireFeature } from '../utils/entitlements';

/** Mounted at /expiry */
export const expiryRouter = Router();
expiryRouter.get('/overview', authorize(...MANAGER_ROLES), getExpiryOverview);

/** Mounted at /purchase-plan */
export const planningRouter = Router();
planningRouter.get('/', authorize(...MANAGER_ROLES), requireFeature('purchase_planning'), getPurchasePlan);

/** Mounted at /shifts — every cashier runs their own till */
export const shiftRouter = Router();
shiftRouter.get('/current', currentShift);
shiftRouter.get('/', listShifts);
shiftRouter.post('/open', openShift);
shiftRouter.post('/:id/close', closeShift);
shiftRouter.get('/handovers', listHandovers);
shiftRouter.get('/handover-candidates', handoverCandidates);
shiftRouter.post('/:id/acknowledge', acknowledgeHandover);
