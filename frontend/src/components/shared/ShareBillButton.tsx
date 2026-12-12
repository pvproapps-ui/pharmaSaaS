import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { saleApi } from '@/api';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { openWhatsApp } from '@/lib/whatsapp';

/** Send the bill link to the customer on WhatsApp (no API cost — opens WhatsApp itself) */
export function ShareBillButton({ saleId, size = 'sm', className }: { saleId: string; size?: 'sm' | 'default'; className?: string }) {
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    try {
      const { data } = await saleApi.share(saleId);
      openWhatsApp(data.data.message, data.data.phone);
      if (navigator.clipboard) navigator.clipboard.writeText(data.data.url).catch(() => {});
    } catch {
      toast({ title: 'Could not prepare the bill link', variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button type="button" size={size} variant="outline" loading={busy} onClick={share}
      className={`gap-1.5 text-emerald-700 border-emerald-300 hover:bg-emerald-50 dark:text-emerald-400 dark:border-emerald-800 ${className ?? ''}`}>
      <MessageCircle className="h-3.5 w-3.5" />WhatsApp
    </Button>
  );
}
