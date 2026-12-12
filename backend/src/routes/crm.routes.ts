import { Router } from 'express';
import { setConsent, customerHistory, createRefill, stopRefill, dueRefills, logMessage, crmSummary } from '../controllers/crm.controller';
import { authorize, MANAGER_ROLES } from '../middleware/auth.middleware';
import { requireFeature } from '../utils/entitlements';

/** Mounted at /crm */
const router = Router();
const manager = authorize(...MANAGER_ROLES);
// Consent and messages can be recorded at the counter by any staff member
router.put('/customers/:id/consent', setConsent);
router.post('/messages', logMessage);
router.get('/refills/due', requireFeature('crm'), dueRefills);
router.post('/refills', requireFeature('crm'), createRefill);
router.delete('/refills/:id', stopRefill);
// Purchase history and retention figures are for managers
router.get('/customers/:id/history', manager, customerHistory);
router.get('/summary', manager, requireFeature('crm'), crmSummary);
export default router;
