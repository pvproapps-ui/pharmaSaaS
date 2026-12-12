import { Router } from 'express';
import { webhook } from '../controllers/billing.controller';
import rateLimit from 'express-rate-limit';
import { getSharedInvoice } from '../controllers/public.controller';

const router = Router();

// Payment gateway → server; authenticated by HMAC signature, not by login
router.post('/razorpay/webhook', webhook);

// No login: customers open these from WhatsApp. Rate-limited against scraping.
router.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
}));

router.get('/invoices/:token', getSharedInvoice);

export default router;
