import { Router } from 'express';
import { getEmployees, getEmployeeById, createEmployee, updateEmployee, deleteEmployee, resetEmployeePassword, toggleEmployeeStatus, getLoginHistory } from '../controllers/employee.controller';
import { authenticate, authorize, requireBranch } from '../middleware/auth.middleware';
import { upload } from '../middleware/upload.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getEmployees);
router.get('/login-history', getLoginHistory);
router.get('/:id', getEmployeeById);
router.post('/', authorize('BRANCH_ADMIN', 'MASTER_ADMIN', 'MANAGER'), upload.single('image'), createEmployee);
router.put('/:id', authorize('BRANCH_ADMIN', 'MASTER_ADMIN', 'MANAGER'), upload.single('image'), updateEmployee);
router.patch('/:id/reset-password', authorize('BRANCH_ADMIN', 'MASTER_ADMIN'), resetEmployeePassword);
router.patch('/:id/toggle-status', authorize('BRANCH_ADMIN', 'MASTER_ADMIN'), toggleEmployeeStatus);
router.delete('/:id', authorize('BRANCH_ADMIN', 'MASTER_ADMIN'), deleteEmployee);

export default router;
