import { Router } from 'express';
import { getSuppliers, getSupplierById, createSupplier, updateSupplier, deleteSupplier, getSupplierLedger, makeSupplierPayment } from '../controllers/supplier.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';
import { upload } from '../middleware/upload.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getSuppliers);
router.get('/:id', getSupplierById);
router.get('/:id/ledger', getSupplierLedger);
router.post('/', upload.single('image'), createSupplier);
router.post('/payment', makeSupplierPayment);
router.put('/:id', upload.single('image'), updateSupplier);
router.delete('/:id', deleteSupplier);

export default router;
