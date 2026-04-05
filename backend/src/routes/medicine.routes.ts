import { Router } from 'express';
import { getMedicines, getMedicineById, createMedicine, updateMedicine, deleteMedicine, generateBarcode, getStockSummary } from '../controllers/medicine.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';
import { upload } from '../middleware/upload.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getMedicines);
router.get('/stock-summary', getStockSummary);
router.get('/:id', getMedicineById);
router.post('/', upload.single('productImage'), createMedicine);
router.put('/:id', upload.single('productImage'), updateMedicine);
router.delete('/:id', deleteMedicine);

export default router;
