import { Router } from 'express';
import {
  getSettings, updateSettings, updateReceiptSettings,
  getBanks, createBank, updateBank, deleteBank,
  getRacks, createRack, deleteRack,
  getDoctors, createDoctor,
  getEmergencyContacts, createEmergencyContact,
} from '../controllers/settings.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';
import { upload } from '../middleware/upload.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getSettings);
router.put('/', upload.single('logo'), updateSettings);
router.put('/receipt', updateReceiptSettings);

router.get('/banks', getBanks);
router.post('/banks', createBank);
router.put('/banks/:id', updateBank);
router.delete('/banks/:id', deleteBank);

router.get('/racks', getRacks);
router.post('/racks', createRack);
router.delete('/racks/:id', deleteRack);

router.get('/doctors', getDoctors);
router.post('/doctors', createDoctor);

router.get('/emergency-contacts', getEmergencyContacts);
router.post('/emergency-contacts', createEmergencyContact);

export default router;
