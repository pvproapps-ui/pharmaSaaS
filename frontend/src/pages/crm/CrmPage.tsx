import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HeartHandshake, MessageCircle, Users, Repeat, BellRing, Gift } from 'lucide-react';
import { crmApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDate } from '@/lib/utils';
import { openWhatsApp } from '@/lib/whatsapp';
import { toast } from '@/hooks/use-toast';
import { StatsCard } from '@/components/shared/StatsCard';
import { Button } from '@/components/ui/button';
import { PageHeader, Panel, Th, Td, Empty, toastError } from '@/components/shared/PageBits';

interface Due { id: string; nextDueAt: string; message: string; phone: string | null; canMessage: boolean; customer: { id: string; name: string; contact: string | null }; medicine: { name: string; instock: number } }
interface Summary {
  customers: number; buyingCustomers: number; active30: number; active90: number; repeatRatePercent: number; lapsedCount: number;
  lapsed: { id: string; name: string; contact: string | null; marketingOptIn: boolean; whatsappOptIn: boolean; lastPurchase: string; spend: number }[];
  consent: { whatsapp: number; marketing: number }; loyaltyPointsOutstanding: number; messagesPrepared30d: Record<string, number>; refillsDueSoon: number; note: string;
}

/** Customer retention: refill reminders due, lapsed customers, consent and loyalty at a glance */
export function CrmPage() {
  const user = useAuthStore((s) => s.user);
  const symbol = user?.branch?.symbol || '₹';
  const shop = user?.branch?.name || 'our pharmacy';
  const qc = useQueryClient();
  const { data: summary } = useQuery({ queryKey: ['crm-summary'], queryFn: () => crmApi.summary().then((r) => r.data.data as Summary) });
  const { data: due = [], isLoading } = useQuery({ queryKey: ['refills-due'], queryFn: () => crmApi.dueRefills(3).then((r) => r.data.data as Due[]) });

  // Log first (consent + weekly limit are checked by the server), then open WhatsApp
  const send = useMutation({
    mutationFn: async (m: { customerId: string; purpose: 'REFILL' | 'CAMPAIGN'; body: string; refId?: string; phone: string | null }) => {
      await crmApi.logMessage({ customerId: m.customerId, purpose: m.purpose, body: m.body, refId: m.refId });
      openWhatsApp(m.body, m.phone);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['refills-due'] }); qc.invalidateQueries({ queryKey: ['crm-summary'] }); toast({ title: 'Opened in WhatsApp — press send there', description: 'Logged as prepared; PharmaSmart cannot see if it was delivered.' }); },
    onError: (e) => toastError(e),
  });

  return (
    <div className="space-y-6 page-enter">
      <PageHeader icon={HeartHandshake} title="Customer Care" subtitle="Bring customers back with timely, consented reminders" />
      {summary && (
        <div className="mobile-tiles grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatsCard title="Active (30 days)" value={summary.active30} subtitle={`${summary.active90} in 90 days`} icon={Users} />
          <StatsCard title="Repeat customers" value={`${summary.repeatRatePercent}%`} subtitle="bought more than once" icon={Repeat} iconBg="bg-emerald-100" iconColor="text-emerald-600" />
          <StatsCard title="Refills due" value={summary.refillsDueSoon} subtitle="next 3 days" icon={BellRing} iconBg="bg-amber-100" iconColor="text-amber-600" />
          <StatsCard title="Loyalty points" value={summary.loyaltyPointsOutstanding} subtitle={`WhatsApp consent: ${summary.consent.whatsapp}`} icon={Gift} iconBg="bg-pink-100" iconColor="text-pink-600" />
        </div>
      )}

      <Panel title="Refill reminders due" subtitle="Only customers who agreed to messages. One tap opens WhatsApp with the message ready.">
        {isLoading ? <Empty>Loading…</Empty> : due.length === 0 ? <Empty>No refills due in the next 3 days. Set reminders from a customer's profile.</Empty> : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50"><tr><Th>Customer</Th><Th>Medicine</Th><Th>Due</Th><Th right>In stock</Th><Th center>Remind</Th></tr></thead>
            <tbody className="divide-y divide-border">
              {due.map((d) => (
                <tr key={d.id}>
                  <Td>{d.customer.name}<p className="text-xs text-muted-foreground">{d.customer.contact ?? 'no phone'}</p></Td>
                  <Td>{d.medicine.name}</Td><Td>{formatDate(d.nextDueAt)}</Td>
                  <Td right className={d.medicine.instock <= 0 ? 'text-red-600 font-semibold' : ''}>{d.medicine.instock}</Td>
                  <Td center><Button size="sm" variant="outline" className="gap-1" disabled={!d.canMessage || !d.phone} loading={send.isPending && send.variables?.refId === d.id}
                    onClick={() => send.mutate({ customerId: d.customer.id, purpose: 'REFILL', body: d.message, refId: d.id, phone: d.phone })}><MessageCircle className="h-3.5 w-3.5" /> WhatsApp</Button></Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {summary && (
        <Panel title={`Customers who stopped coming (${summary.lapsedCount})`} subtitle="Bought before, nothing in the last 60 days. Offers only to those who agreed to promotions.">
          {summary.lapsed.length === 0 ? <Empty>None. 🎉</Empty> : (
            <table className="w-full text-sm">
              <thead className="bg-muted/50"><tr><Th>Customer</Th><Th>Last purchase</Th><Th right>Spent (all time)</Th><Th center>Invite back</Th></tr></thead>
              <tbody className="divide-y divide-border">
                {summary.lapsed.map((c) => (
                  <tr key={c.id}>
                    <Td>{c.name}<p className="text-xs text-muted-foreground">{c.contact ?? 'no phone'}</p></Td>
                    <Td>{formatDate(c.lastPurchase)}</Td><Td right>{formatCurrency(c.spend, symbol)}</Td>
                    <Td center>{c.marketingOptIn && c.whatsappOptIn ? (
                      <Button size="sm" variant="outline" className="gap-1" onClick={() => send.mutate({ customerId: c.id, purpose: 'CAMPAIGN', phone: c.contact, body: `Hello ${c.name}, we haven't seen you at ${shop} for a while. We're here whenever you need your medicines — reply to order and we'll keep it ready. Reply STOP to stop these messages.` })}>
                        <MessageCircle className="h-3.5 w-3.5" /> Invite</Button>
                    ) : <span className="text-xs text-muted-foreground">no consent</span>}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="text-xs text-muted-foreground p-3 border-t border-border">{summary.note} Messages prepared in 30 days: {Object.entries(summary.messagesPrepared30d).map(([k, v]) => `${k.toLowerCase()} ${v}`).join(', ') || 'none'}.</p>
        </Panel>
      )}
    </div>
  );
}
