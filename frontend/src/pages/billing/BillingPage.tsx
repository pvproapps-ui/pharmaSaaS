import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, CheckCircle2, Printer, Lock } from 'lucide-react';
import { billingApi } from '@/api';
import { formatCurrency, formatDate } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { PageHeader, Panel, PillTabs, Th, Td, Empty, toastError } from '@/components/shared/PageBits';

interface Plan { id: string; name: string; description: string | null; monthlyPrice: number; yearlyPrice: number; features: string[] | null; entitlements: string[] | null; maxUsers: number | null; maxMedicines: number | null }
interface Payment { id: string; createdAt: string; paidAt: string | null; status: string; total: number; invoiceNo: string | null; interval: string; orderId: string }
interface Billing {
  gatewayEnabled: boolean; gstPercent: number; featureNames: Record<string, string>;
  access: { level: string; endDate: string | null; status: string | null }; features: 'all' | string[];
  current: { plan: string; interval: string; status: string; startDate: string; endDate: string } | null;
  plans: Plan[]; payments: Payment[];
}
interface Invoice { invoiceNo: string; date: string; seller: { name: string; gstin: string | null; stateCode: string }; buyer: { name: string; address: string | null; gstNumber: string | null; stateCode: string | null } | null; description: string; sac: string; taxable: number; gstPercent: number; cgst: number; sgst: number; igst: number; total: number; paymentRef: string | null }

declare global { interface Window { Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: unknown) => void) => void } } }

/** Razorpay's hosted checkout script, loaded only when paying */
const loadCheckout = () => new Promise<boolean>((ok) => {
  if (window.Razorpay) return ok(true);
  const s = Object.assign(document.createElement('script'), { src: 'https://checkout.razorpay.com/v1/checkout.js', onload: () => ok(true), onerror: () => ok(false) });
  document.body.appendChild(s);
});

/** Branch admin: plan, renewal and payments for their own PharmaSmart subscription */
export function BillingPage() {
  const qc = useQueryClient();
  const [interval, setInterval] = useState<'YEARLY' | 'MONTHLY'>('YEARLY');
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['billing'], queryFn: () => billingApi.status().then((r) => r.data.data as Billing) });
  const money = (v: number) => formatCurrency(v, '₹');

  const pay = useMutation({
    mutationFn: async (plan: Plan) => {
      if (!(await loadCheckout())) throw new Error('Could not load the payment window — check the internet connection');
      const o = (await billingApi.checkout(plan.id, interval)).data.data;
      await new Promise<void>((resolve, reject) => {
        const rz = new window.Razorpay!({
          key: o.keyId, order_id: o.orderId, amount: o.amount, currency: o.currency, name: 'PharmaSmart',
          description: `${o.plan} — ${interval.toLowerCase()}`, prefill: o.prefill, theme: { color: '#4f46e5' },
          // The server checks Razorpay's signature before extending the subscription
          handler: (resp: Record<string, string>) => billingApi.verify(resp).then(() => resolve(), reject),
          modal: { ondismiss: () => reject(new Error('Payment cancelled')) },
        });
        rz.on('payment.failed', () => reject(new Error('Payment failed — no money was taken for the subscription')));
        rz.open();
      });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['billing'] }); qc.invalidateQueries({ queryKey: ['me-subscription'] }); toast({ title: 'Payment verified — subscription extended', variant: 'success' }); },
    onError: (e) => toastError(e, (e as Error).message),
  });
  const openInvoice = async (id: string) => { try { setInvoice((await billingApi.invoice(id)).data.data); } catch (e) { toastError(e); } };

  if (isLoading || !data) return <Empty>Loading…</Empty>;
  const has = (k: string) => data.features === 'all' || data.features.includes(k);

  return (
    <div className="space-y-6 page-enter">
      <PageHeader icon={CreditCard} title="Subscription & Billing" subtitle="Your PharmaSmart plan, renewal and payment receipts" />

      <Panel>
        <div className="p-4 flex flex-wrap items-center gap-4">
          <div className="flex-1 min-w-0">
            <p className="text-xs text-muted-foreground">Current plan</p>
            <p className="text-xl font-bold">{data.current?.plan ?? 'Not on a paid plan'}</p>
            {data.current && <p className="text-sm text-muted-foreground">{data.current.interval.toLowerCase()} · valid till {formatDate(data.current.endDate)}</p>}
          </div>
          <Badge variant={data.access.level === 'full' ? 'success' : data.access.level === 'grace' ? 'warning' : 'destructive'}>
            {data.access.level === 'full' ? 'Active' : data.access.level === 'grace' ? 'Grace period' : 'Read-only'}
          </Badge>
        </div>
        <div className="px-4 pb-4 flex flex-wrap gap-2">
          {Object.entries(data.featureNames).map(([k, label]) => (
            <span key={k} className={`text-xs rounded-full border px-2.5 py-1 flex items-center gap-1 ${has(k) ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-border text-muted-foreground'}`}>
              {has(k) ? <CheckCircle2 className="h-3 w-3" /> : <Lock className="h-3 w-3" />}{label}
            </span>
          ))}
        </div>
      </Panel>

      <div className="flex flex-wrap items-center gap-3">
        <PillTabs value={interval} onChange={setInterval} options={[{ value: 'YEARLY', label: 'Yearly' }, { value: 'MONTHLY', label: 'Monthly' }]} />
        <p className="text-xs text-muted-foreground">Prices exclude GST ({data.gstPercent}%). Renewing early continues from your current end date.</p>
      </div>

      {!data.gatewayEnabled && <p className="text-sm rounded-xl border border-amber-200 bg-amber-50 text-amber-900 p-3">Online payment is not switched on yet. To renew or upgrade, contact PharmaSmart support.</p>}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {data.plans.map((p) => {
          const price = interval === 'YEARLY' ? p.yearlyPrice : p.monthlyPrice;
          return (
            <Panel key={p.id} className={data.current?.plan === p.name ? 'border-primary' : ''}>
              <div className="p-4 space-y-3">
                <div><p className="font-semibold">{p.name}</p>{p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}</div>
                <p className="text-2xl font-extrabold">{money(price)}<span className="text-sm font-normal text-muted-foreground"> /{interval === 'YEARLY' ? 'year' : 'month'}</span></p>
                {Array.isArray(p.features) && p.features.length > 0 && <ul className="text-sm space-y-1">{p.features.map((f) => <li key={f} className="flex gap-1.5"><CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0 mt-0.5" />{f}</li>)}</ul>}
                <p className="text-xs text-muted-foreground">{p.maxUsers ? `${p.maxUsers} users` : 'Unlimited users'} · {p.maxMedicines ? `${p.maxMedicines} medicines` : 'unlimited medicines'}</p>
                <Button className="w-full" disabled={!data.gatewayEnabled || price <= 0} loading={pay.isPending && pay.variables?.id === p.id} onClick={() => pay.mutate(p)}>
                  {data.current?.plan === p.name ? 'Renew' : 'Choose'} · {money(Math.round(price * (1 + data.gstPercent / 100) * 100) / 100)} incl. GST
                </Button>
              </div>
            </Panel>
          );
        })}
      </div>

      <Panel title="Payments">
        {data.payments.length === 0 ? <Empty>No online payments yet.</Empty> : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50"><tr><Th>Date</Th><Th>For</Th><Th right>Amount</Th><Th center>Status</Th><Th center>Invoice</Th></tr></thead>
            <tbody className="divide-y divide-border">
              {data.payments.map((p) => (
                <tr key={p.id}>
                  <Td>{formatDate(p.paidAt ?? p.createdAt)}</Td><Td>{p.interval.toLowerCase()}</Td><Td right>{money(p.total)}</Td>
                  <Td center><Badge variant={p.status === 'PAID' ? 'success' : p.status === 'CREATED' ? 'secondary' : 'destructive'}>{p.status === 'CREATED' ? 'not completed' : p.status.toLowerCase().replace('_', ' ')}</Badge></Td>
                  <Td center>{p.invoiceNo && <Button size="sm" variant="outline" onClick={() => openInvoice(p.id)}>{p.invoiceNo}</Button>}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Dialog open={!!invoice} onClose={() => setInvoice(null)} size="lg" title="Tax invoice">
        {invoice && (
          <div className="space-y-3 text-sm print-area">
            <div className="flex justify-between gap-4">
              <div><p className="font-bold">{invoice.seller.name}</p>{invoice.seller.gstin && <p>GSTIN {invoice.seller.gstin}</p>}</div>
              <div className="text-right"><p className="font-bold">{invoice.invoiceNo}</p><p>{formatDate(invoice.date)}</p></div>
            </div>
            <div><p className="text-muted-foreground">Billed to</p><p className="font-semibold">{invoice.buyer?.name}</p>{invoice.buyer?.address && <p>{invoice.buyer.address}</p>}{invoice.buyer?.gstNumber && <p>GSTIN {invoice.buyer.gstNumber}</p>}</div>
            <table className="w-full border border-border">
              <tbody className="divide-y divide-border">
                <tr><Td>{invoice.description} (SAC {invoice.sac})</Td><Td right>{money(invoice.taxable)}</Td></tr>
                {invoice.cgst > 0 && <tr><Td>CGST {invoice.gstPercent / 2}%</Td><Td right>{money(invoice.cgst)}</Td></tr>}
                {invoice.sgst > 0 && <tr><Td>SGST {invoice.gstPercent / 2}%</Td><Td right>{money(invoice.sgst)}</Td></tr>}
                {invoice.igst > 0 && <tr><Td>IGST {invoice.gstPercent}%</Td><Td right>{money(invoice.igst)}</Td></tr>}
                <tr className="font-bold"><Td>Total</Td><Td right>{money(invoice.total)}</Td></tr>
              </tbody>
            </table>
            {invoice.paymentRef && <p className="text-xs text-muted-foreground">Paid online · ref {invoice.paymentRef}</p>}
            <div className="flex justify-end gap-2"><Button variant="outline" className="gap-1" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</Button><Button onClick={() => setInvoice(null)}>Close</Button></div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
