import { Router } from 'express';
import { getEmployees, getEmployeeById, createEmployee, updateEmployee, deleteEmployee, resetEmployeePassword, toggleEmployeeStatus, getLoginHistory } from '../controllers/employee.controller';
import { authenticate, authorize, requireBranch, MANAGER_ROLES, ADMIN_ROLES } from '../middleware/auth.middleware';
import { upload } from '../middleware/upload.middleware';
import { validate } from '../middleware/validate.middleware';
import { createEmployeeSchema, updateEmployeeSchema, resetPasswordSchema } from '../schemas';

const router = Router();

router.use(authenticate, requireBranch);

router.get('/', authorize(...MANAGER_ROLES), getEmployees);
router.get('/login-history', authorize(...ADMIN_ROLES), getLoginHistory);
router.get('/:id', authorize(...MANAGER_ROLES), getEmployeeById);
router.post('/', authorize(...MANAGER_ROLES), upload.single('image'), validate(createEmployeeSchema), createEmployee);
router.put('/:id', authorize(...MANAGER_ROLES), upload.single('image'), validate(updateEmployeeSchema, { emptyAs: 'null' }), updateEmployee);
router.patch('/:id/reset-password', authorize(...ADMIN_ROLES), validate(resetPasswordSchema), resetEmployeePassword);
router.patch('/:id/toggle-status', authorize(...ADMIN_ROLES), toggleEmployeeStatus);
router.delete('/:id', authorize(...ADMIN_ROLES), deleteEmployee);

export default router;
