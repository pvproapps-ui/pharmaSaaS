import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number, symbol = '$'): string {
  return `${symbol}${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDate(date: string | Date | null | undefined): string {
  if (!date) return '—';
  return new Date(date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(date: string | Date | null | undefined): string {
  if (!date) return '—';
  return new Date(date).toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function isExpired(date: string | null | undefined): boolean {
  if (!date) return false;
  return new Date(date) < new Date();
}

export function isExpiringSoon(date: string | null | undefined, days = 30): boolean {
  if (!date) return false;
  const d = new Date(date);
  const now = new Date();
  return d > now && d <= new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

export function getInitials(name: string): string {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export function generateInvoiceNo(prefix = 'INV'): string {
  return `${prefix}-${Date.now()}`;
}
