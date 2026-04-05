import { Router } from 'express';
import { collectPayment, getCustomerPayments, getPendingCredits } from '../controllers/salePayment.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { salePaymentSchema } from '../schemas';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/pending-credits', getPendingCredits);
router.get('/customer/:customerId', getCustomerPayments);
router.post('/', validate(salePaymentSchema), collectPayment);

export default router;
