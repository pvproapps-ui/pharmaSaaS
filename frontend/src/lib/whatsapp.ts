/** Indian mobile → wa.me number (91XXXXXXXXXX), or null */
export function waNumber(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return null;
}

/**
 * Open WhatsApp with a ready message. Uses the WhatsApp app on phones and
 * WhatsApp Web on desktop; with no number, WhatsApp asks whom to send it to.
 */
export function openWhatsApp(message: string, phone?: string | null) {
  const num = waNumber(phone);
  const url = `https://wa.me/${num ?? ''}?text=${encodeURIComponent(message)}`;
  window.open(url, '_blank', 'noopener');
}

/** Friendly balance reminder for a customer with dues */
export function duesReminderMessage(opts: { name: string; shop: string; due: number; symbol?: string }) {
  const amount = `${opts.symbol ?? '₹'}${opts.due.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `Hello ${opts.name}, this is a friendly reminder from ${opts.shop}: ${amount} is pending on your account. Please pay at your convenience. Thank you!`;
}
