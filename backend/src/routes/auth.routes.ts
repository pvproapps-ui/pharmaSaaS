import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { login, logout, refreshTokenHandler, getMe, changePassword, forgotPassword, resetPasswordWithToken, setLanguage } from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { loginSchema, changePasswordSchema, forgotPasswordSchema, resetPasswordWithTokenSchema, languageSchema } from '../schemas';

const router = Router();

// Strict rate limit on login — 10 attempts per 15 minutes per IP
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Too many login attempts. Please try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
  // The automated test suite logs in many times from one address
  skip: () => process.env.NODE_ENV === 'test',
});

// Separate budget so password-reset requests can't lock people out of signing in
const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { success: false, message: 'Too many password reset attempts. Please try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
  // The automated test suite logs in many times from one address
  skip: () => process.env.NODE_ENV === 'test',
});

router.post('/login', loginLimiter, validate(loginSchema), login);
router.post('/refresh', refreshTokenHandler);
router.post('/forgot-password', resetLimiter, validate(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', resetLimiter, validate(resetPasswordWithTokenSchema), resetPasswordWithToken);
router.post('/logout', authenticate, logout);
router.get('/me', authenticate, getMe);
router.put('/language', authenticate, validate(languageSchema), setLanguage);
router.put('/change-password', authenticate, validate(changePasswordSchema), changePassword);

export default router;
