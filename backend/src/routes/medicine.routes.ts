import { Router } from 'express';
import { priceHistory } from '../controllers/procurement.controller';
import { getMedicines, getMedicineById, createMedicine, updateMedicine, deleteMedicine, getStockSummary, findByBarcode, getSubstitutes } from '../controllers/medicine.controller';
import { authenticate, authorize, requireBranch, ADMIN_ROLES, MANAGER_ROLES } from '../middleware/auth.middleware';
import { upload, uploadSheet } from '../middleware/upload.middleware';
import { importMedicines, importTemplate } from '../controllers/import.controller';
import { validate } from '../middleware/validate.middleware';
import { createMedicineSchema, updateMedicineSchema } from '../schemas';

const router = Router();

router.use(authenticate, requireBranch);

router.get('/', getMedicines);
router.get('/stock-summary', getStockSummary);
router.get('/barcode/:code', findByBarcode);
router.get('/import/template', authorize(...MANAGER_ROLES), importTemplate);
router.post('/import', authorize(...MANAGER_ROLES), uploadSheet.single('file'), importMedicines);
router.get('/:id/substitutes', getSubstitutes);
router.get('/:id/price-history', authorize(...MANAGER_ROLES), priceHistory);
router.get('/:id', getMedicineById);
router.post('/', authorize(...MANAGER_ROLES), upload.single('productImage'), validate(createMedicineSchema), createMedicine);
router.put('/:id', authorize(...MANAGER_ROLES), upload.single('productImage'), validate(updateMedicineSchema, { emptyAs: 'null' }), updateMedicine);
router.delete('/:id', authorize(...ADMIN_ROLES), deleteMedicine);

export default router;
