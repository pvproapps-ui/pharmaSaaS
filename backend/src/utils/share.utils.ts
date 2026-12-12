import crypto from 'crypto';
import { config } from '../config';

/**
 * Shareable invoice links: "<saleId>.<signature>". The HMAC means a link can't
 * be forged or altered to reveal another invoice, and no table is needed.
 */
const sign = (saleId: string) =>
  crypto.createHmac('sha256', `${config.jwt.secret}:invoice-share`).update(saleId).digest('base64url').slice(0, 22);

export const invoiceShareToken = (saleId: string) => `${saleId}.${sign(saleId)}`;

export function verifyInvoiceShareToken(token: string): string | null {
  const [saleId, sig] = token.split('.');
  if (!saleId || !sig) return null;
  const expected = sign(saleId);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? saleId : null;
}

export const appUrl = () => (process.env.APP_URL || process.env.CORS_ORIGIN || '').replace(/\/$/, '');

/** Indian mobile number → wa.me format (91XXXXXXXXXX); null if it doesn't look like a mobile */
export function whatsappNumber(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return null;
}
