import { Router } from 'express';
import {
  getSettings, updateSettings, updateReceiptSettings,
  getBanks, createBank, updateBank, deleteBank,
  getRacks, createRack, deleteRack,
  getDoctors, createDoctor, updateDoctor, deleteDoctor,
  getEmergencyContacts, createEmergencyContact, updateEmergencyContact, deleteEmergencyContact,
  getOnboarding, completeOnboarding,
} from '../controllers/settings.controller';
import { authenticate, authorize, requireBranch, ADMIN_ROLES, MANAGER_ROLES } from '../middleware/auth.middleware';
import { upload } from '../middleware/upload.middleware';
import { validate } from '../middleware/validate.middleware';
import { bankSchema, rackSchema, doctorSchema, emergencyContactSchema } from '../schemas';

const router = Router();
router.use(authenticate, requireBranch);

const admin = authorize(...ADMIN_ROLES);
const manager = authorize(...MANAGER_ROLES);

router.get('/', getSettings);
router.get('/onboarding', admin, getOnboarding);
router.post('/onboarding/complete', admin, completeOnboarding);
router.put('/', admin, upload.single('logo'), updateSettings);
router.put('/receipt', admin, updateReceiptSettings);

router.get('/banks', manager, getBanks);
router.post('/banks', admin, validate(bankSchema), createBank);
router.put('/banks/:id', admin, validate(bankSchema.partial(), { emptyAs: 'null' }), updateBank);
router.delete('/banks/:id', admin, deleteBank);

router.get('/racks', getRacks);
router.post('/racks', manager, validate(rackSchema), createRack);
router.delete('/racks/:id', manager, deleteRack);

// Doctors are picked at the POS, so any staff member can add one
router.get('/doctors', getDoctors);
router.post('/doctors', validate(doctorSchema), createDoctor);
router.put('/doctors/:id', manager, validate(doctorSchema.partial(), { emptyAs: 'null' }), updateDoctor);
router.delete('/doctors/:id', manager, deleteDoctor);

router.get('/emergency-contacts', getEmergencyContacts);
router.post('/emergency-contacts', manager, validate(emergencyContactSchema), createEmergencyContact);
router.put('/emergency-contacts/:id', manager, validate(emergencyContactSchema.partial(), { emptyAs: 'null' }), updateEmergencyContact);
router.delete('/emergency-contacts/:id', manager, deleteEmergencyContact);

export default router;
