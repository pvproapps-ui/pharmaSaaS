import { Router } from 'express';
import { currentDay, startDay, getDay, closeDay, reopenDay, listDays } from '../controllers/dayBook.controller';
import { authorize, requireBranch, MANAGER_ROLES, ADMIN_ROLES } from '../middleware/auth.middleware';

/** Mounted at /day-book — anyone can see today's status and start the day; closing is for managers */
const router = Router();
router.use(requireBranch);

router.get('/current', currentDay);
router.post('/start', startDay);
router.get('/', authorize(...MANAGER_ROLES), listDays);
router.get('/:id', authorize(...MANAGER_ROLES), getDay);
router.post('/:id/close', authorize(...MANAGER_ROLES), closeDay);
router.post('/:id/reopen', authorize(...ADMIN_ROLES), reopenDay);

export default router;
