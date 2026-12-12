import { Router } from 'express';
import { getCustomers, getCustomerById, createCustomer, updateCustomer, deleteCustomer, getCustomerLedger } from '../controllers/customer.controller';
import { authenticate, authorize, requireBranch, ADMIN_ROLES, MANAGER_ROLES } from '../middleware/auth.middleware';
import { importContacts } from '../controllers/contactImport.controller';
import { upload, uploadSheet } from '../middleware/upload.middleware';
import { validate } from '../middleware/validate.middleware';
import { createCustomerSchema, updateCustomerSchema } from '../schemas';

const router = Router();

router.use(authenticate, requireBranch);

router.get('/', getCustomers);
router.post('/import', authorize(...MANAGER_ROLES), uploadSheet.single('file'), importContacts('customers'));
router.get('/:id', getCustomerById);
router.get('/:id/ledger', getCustomerLedger);
router.post('/', upload.single('image'), validate(createCustomerSchema), createCustomer);
router.put('/:id', upload.single('image'), validate(updateCustomerSchema, { emptyAs: 'null' }), updateCustomer);
router.delete('/:id', authorize(...ADMIN_ROLES), deleteCustomer);

export default router;
