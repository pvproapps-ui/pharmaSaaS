import { Router } from 'express';
import {
  listMolecules, listCompositions, createComposition, listMasterProducts, createMasterProduct, updateMasterProduct,
  importMasterProducts, adoptProducts, unlinkedMedicines, linkMedicines, searchNationalDrugs, importNationalDrugs,
} from '../controllers/catalog.controller';
import { authenticate, authorize, MANAGER_ROLES } from '../middleware/auth.middleware';
import { requireActiveSubscription } from '../middleware/subscription.middleware';
import { uploadSheet } from '../middleware/upload.middleware';

/** Mounted at /catalog — the universal salt/composition list and the Product Master */
const router = Router();
router.use(authenticate, requireActiveSubscription);
const manager = authorize(...MANAGER_ROLES);
// Everyone can look things up (POS, purchase screens)
router.get('/molecules', listMolecules);
router.get('/compositions', listCompositions);
router.get('/products', listMasterProducts);
// Pharmacies add compositions while creating medicines; master admin curates products
router.post('/compositions', manager, createComposition);
router.post('/products', authorize('MASTER_ADMIN'), createMasterProduct);
router.put('/products/:id', authorize('MASTER_ADMIN'), updateMasterProduct);
router.post('/products/import', authorize('MASTER_ADMIN'), uploadSheet.single('file'), importMasterProducts);
// National drug codes (NRCeS): managers and the master admin can bring medicines into the master
router.get('/national', authorize('MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'), searchNationalDrugs);
router.post('/national/import', authorize('MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'), importNationalDrugs);
// A pharmacy's own list
router.post('/adopt', manager, adoptProducts);
router.get('/unlinked', manager, unlinkedMedicines);
router.post('/link', manager, linkMedicines);
export default router;
