import { Router } from 'express';
import { getCustomers, getCustomerById, createCustomer, updateCustomer, deleteCustomer, getCustomerLedger } from '../controllers/customer.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';
import { upload } from '../middleware/upload.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getCustomers);
router.get('/:id', getCustomerById);
router.get('/:id/ledger', getCustomerLedger);
router.post('/', upload.single('image'), createCustomer);
router.put('/:id', upload.single('image'), updateCustomer);
router.delete('/:id', deleteCustomer);

export default router;
