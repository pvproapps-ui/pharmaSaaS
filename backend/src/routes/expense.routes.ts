import { Router } from 'express';
import { getExpenses, createExpense, deleteExpense } from '../controllers/expense.controller';
import { authenticate, authorize, requireBranch, ADMIN_ROLES, MANAGER_ROLES } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { expenseSchema } from '../schemas';

const router = Router();

router.use(authenticate, requireBranch);

// Counter staff pay small expenses from their drawer during a shift; only managers see the list
router.post('/', validate(expenseSchema), createExpense);
router.get('/', authorize(...MANAGER_ROLES), getExpenses);
router.delete('/:id', authorize(...ADMIN_ROLES), deleteExpense);

export default router;
