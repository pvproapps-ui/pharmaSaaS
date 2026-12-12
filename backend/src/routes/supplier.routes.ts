import { Router } from 'express';
import { uploadSheet } from '../middleware/upload.middleware';
import { importContacts } from '../controllers/contactImport.controller';
import { supplierPerformance } from '../controllers/procurement.controller';
import { getSuppliers, getSupplierById, createSupplier, updateSupplier, deleteSupplier, getSupplierLedger, makeSupplierPayment } from '../controllers/supplier.controller';
import { authenticate, authorize, requireBranch, ADMIN_ROLES, MANAGER_ROLES } from '../middleware/auth.middleware';
import { upload } from '../middleware/upload.middleware';
import { validate } from '../middleware/validate.middleware';
import { createSupplierSchema, updateSupplierSchema, supplierPaymentSchema } from '../schemas';

const router = Router();

router.use(authenticate, requireBranch);

const manager = authorize(...MANAGER_ROLES);

router.get('/', getSuppliers);
router.post('/import', manager, uploadSheet.single('file'), importContacts('suppliers'));
router.get('/:id', getSupplierById);
router.get('/:id/ledger', manager, getSupplierLedger);
router.get('/:id/performance', manager, supplierPerformance);
router.post('/', manager, upload.single('image'), validate(createSupplierSchema), createSupplier);
router.post('/payment', manager, validate(supplierPaymentSchema), makeSupplierPayment);
router.put('/:id', manager, upload.single('image'), validate(updateSupplierSchema, { emptyAs: 'null' }), updateSupplier);
router.delete('/:id', authorize(...ADMIN_ROLES), deleteSupplier);

export default router;
