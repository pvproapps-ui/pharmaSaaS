import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { X, CreditCard, RefreshCw, Gift, Clock, CheckCircle2, AlertTriangle, Plus } from 'lucide-react';
import { subscriptionApi } from '@/api';
import { Branch, BranchSubscription, SubscriptionPlan, Referral } from '@/types';
import { Button } from '@/components/ui/button';
import { SubscriptionBadge } from '@/components/shared/SubscriptionBadge';
import { toast } from '@/hooks/use-toast';
import { formatDate, formatCurrency } from '@/lib/utils';
import { cn } from '@/lib/utils';

interface Props {
  branch: Branch;
  onClose: () => void;
}

type Tab = 'overview' | 'renew' | 'referrals';

const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'ONLINE'];

function daysUntil(d: string) { return Math.ceil((new Date(d).getTime() - Date.now()) / 86400000); }

export function BillingModal({ branch, onClose }: Props) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('overview');

  // Subscription data
  const { data: subData, isLoading: subLoading } = useQuery({
    queryKey: ['branch-subscription', branch.id],
    queryFn: () => subscriptionApi.getBranchSubscription(branch.id).then((r) => r.data.data),
  });

  const { data: plans = [] } = useQuery({
    queryKey: ['subscription-plans'],
    queryFn: () => subscriptionApi.getPlans().then((r) => r.data.data),
  });

  const { data: referrals = [] } = useQuery({
    queryKey: ['branch-referrals', branch.id],
    queryFn: () => subscriptionApi.getBranchReferrals(branch.id).then((r) => r.data.data),
    enabled: tab === 'referrals',
  });

  const current: BranchSubscription | null = subData?.current ?? null;

  // Renew form state
  const [form, setForm] = useState({
    planId: current?.planId ?? (plans[0]?.id ?? ''),
    interval: (current?.interval ?? 'MONTHLY') as 'MONTHLY' | 'YEARLY',
    gracePeriodDays: '7',
    paymentMethod: 'CASH',
    paymentReference: '',
    paymentBank: '',
    paymentNotes: '',
    notes: '',
  });

  // Referral form state
  const [refForm, setRefForm] = useState({ discountAmount: '', discountPercent: '', refereeEmail: '', expiresAt: '' });

  const selectedPlan = (plans as SubscriptionPlan[]).find((p) => p.id === form.planId);
  const basePrice = selectedPlan ? (form.interval === 'YEARLY' ? Number(selectedPlan.yearlyPrice) : Number(selectedPlan.monthlyPrice)) : 0;
  const amcAmount = (form.interval === 'YEARLY' && current) ? Number(selectedPlan?.amcCharge ?? 0) : 0;
  const total = basePrice + amcAmount;

  const renewMutation = useMutation({
    mutationFn: () => subscriptionApi.renewSubscription(branch.id, {
      ...form,
      pricePaid: total.toString(),
      amcPaid: amcAmount.toString(),
      discountApplied: '0',
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['branch-subscription', branch.id] });
      qc.invalidateQueries({ queryKey: ['branches'] });
      toast({ title: 'Subscription renewed!', variant: 'success' });
      setTab('overview');
    },
    onError: () => toast({ title: 'Failed to renew', variant: 'destructive' }),
  });

  const createSubMutation = useMutation({
    mutationFn: () => subscriptionApi.createSubscription(branch.id, {
      ...form,
      pricePaid: total.toString(),
      otcPaid: selectedPlan ? Number(selectedPlan.otcCharge).toString() : '0',
      amcPaid: '0',
      discountApplied: '0',
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['branch-subscription', branch.id] });
      qc.invalidateQueries({ queryKey: ['branches'] });
      toast({ title: 'Subscription created!', variant: 'success' });
      setTab('overview');
    },
    onError: () => toast({ title: 'Failed to create subscription', variant: 'destructive' }),
  });

  const createReferralMutation = useMutation({
    mutationFn: () => subscriptionApi.createReferral({
      referrerBranchId: branch.id,
      refereeEmail: refForm.refereeEmail || undefined,
      discountAmount: refForm.discountAmount || '0',
      discountPercent: refForm.discountPercent || undefined,
      expiresAt: refForm.expiresAt || undefined,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['branch-referrals', branch.id] });
      toast({ title: 'Referral created!', variant: 'success' });
      setRefForm({ discountAmount: '', discountPercent: '', refereeEmail: '', expiresAt: '' });
    },
    onError: () => toast({ title: 'Failed to create referral', variant: 'destructive' }),
  });

  const statusColors: Record<string, string> = {
    ACTIVE: 'text-emerald-600',
    GRACE: 'text-amber-600',
    EXPIRED: 'text-red-600',
    SUSPENDED: 'text-slate-500',
    PENDING: 'text-blue-600',
    REDEEMED: 'text-emerald-600',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <CreditCard className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h2 className="text-base font-bold">Billing — {branch.name}</h2>
              <div className="flex items-center gap-2 mt-0.5">
                <SubscriptionBadge sub={current} />
                <span className="text-xs text-muted-foreground">{branch.code}</span>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 px-5 pt-3 flex-shrink-0 border-b border-border pb-3">
          {([['overview', 'Overview'], ['renew', current ? 'Renew' : 'Assign Plan'], ['referrals', 'Referrals']] as [Tab, string][]).map(([key, label]) => (
            <button key={key} onClick={() => setTab(key)}
              className={cn('px-3 py-1.5 rounded-lg text-sm font-medium transition-colors',
                tab === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
              )}>
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5">

          {/* ── Overview ── */}
          {tab === 'overview' && (
            <div className="space-y-4">
              {subLoading ? (
                <div className="space-y-3 animate-pulse">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-10 rounded-lg bg-muted" />)}</div>
              ) : current ? (
                <>
                  {/* Status card */}
                  <div className={cn('rounded-xl p-4 border',
                    current.status === 'ACTIVE' ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-900/20 dark:border-emerald-800' :
                    current.status === 'GRACE'  ? 'bg-amber-50 border-amber-200 dark:bg-amber-900/20 dark:border-amber-800' :
                    'bg-red-50 border-red-200 dark:bg-red-900/20 dark:border-red-800'
                  )}>
                    <div className="flex items-center gap-2 mb-2">
                      {current.status === 'ACTIVE' ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> :
                       current.status === 'GRACE'  ? <Clock className="h-4 w-4 text-amber-600" /> :
                       <AlertTriangle className="h-4 w-4 text-red-600" />}
                      <span className={cn('font-semibold text-sm', statusColors[current.status])}>
                        {current.status === 'ACTIVE' ? `Active — ${daysUntil(current.endDate)} days remaining` :
                         current.status === 'GRACE'  ? 'Grace Period — Renew immediately' : 'Expired'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div><span className="text-muted-foreground text-xs">Plan</span><p className="font-semibold">{current.plan?.name ?? '—'} ({current.interval})</p></div>
                      <div><span className="text-muted-foreground text-xs">Start</span><p className="font-semibold">{formatDate(current.startDate)}</p></div>
                      <div><span className="text-muted-foreground text-xs">Expiry</span><p className="font-semibold">{formatDate(current.endDate)}</p></div>
                      <div><span className="text-muted-foreground text-xs">Grace</span><p className="font-semibold">{current.gracePeriodDays} days</p></div>
                    </div>
                  </div>

                  {/* Pricing */}
                  <div className="rounded-xl border border-border p-4 space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Payment Summary</p>
                    <Row label="Plan Price" value={formatCurrency(current.pricePaid, '₹')} />
                    {Number(current.otcPaid) > 0 && <Row label="OTC (Onboarding)" value={formatCurrency(current.otcPaid, '₹')} />}
                    {Number(current.amcPaid) > 0 && <Row label="AMC" value={formatCurrency(current.amcPaid, '₹')} />}
                    {Number(current.discountApplied) > 0 && <Row label="Referral Discount" value={`−${formatCurrency(current.discountApplied, '₹')}`} className="text-emerald-600" />}
                  </div>

                  {/* Payment history */}
                  {current.payments && current.payments.length > 0 && (
                    <div className="rounded-xl border border-border overflow-hidden">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide px-4 py-2.5 border-b border-border bg-muted/30">Payment History</p>
                      <table className="w-full text-sm">
                        <thead><tr className="border-b border-border bg-muted/20 text-xs text-muted-foreground">
                          <th className="text-left px-4 py-2">Date</th>
                          <th className="text-left px-4 py-2">Method</th>
                          <th className="text-right px-4 py-2">Amount</th>
                        </tr></thead>
                        <tbody className="divide-y divide-border">
                          {current.payments.map((p) => (
                            <tr key={p.id}>
                              <td className="px-4 py-2 text-xs">{formatDate(p.paidAt)}</td>
                              <td className="px-4 py-2 text-xs">{p.method}</td>
                              <td className="px-4 py-2 text-right font-semibold">{formatCurrency(p.amount, '₹')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-center py-12">
                  <CreditCard className="h-12 w-12 mx-auto mb-3 text-muted-foreground opacity-30" />
                  <p className="font-semibold text-muted-foreground">No subscription assigned</p>
                  <p className="text-xs text-muted-foreground mt-1 mb-4">Assign a plan to activate this branch</p>
                  <Button size="sm" onClick={() => setTab('renew')}>Assign Plan</Button>
                </div>
              )}
            </div>
          )}

          {/* ── Renew / Assign ── */}
          {tab === 'renew' && (
            <div className="space-y-4">
              {/* Plan selector */}
              <div>
                <label className="text-sm font-medium block mb-2">Select Plan</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(plans as SubscriptionPlan[]).filter((p) => p.isActive).map((p) => (
                    <button key={p.id} onClick={() => setForm({ ...form, planId: p.id })}
                      className={cn('text-left p-3 rounded-xl border-2 transition-all',
                        form.planId === p.id ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'
                      )}>
                      <p className="font-semibold text-sm">{p.name}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">Monthly: {formatCurrency(p.monthlyPrice, '₹')}</p>
                      <p className="text-xs text-muted-foreground">Yearly: {formatCurrency(p.yearlyPrice, '₹')}</p>
                      {Number(p.otcCharge) > 0 && <p className="text-xs text-blue-600 mt-0.5">OTC: {formatCurrency(p.otcCharge, '₹')}</p>}
                      {Number(p.amcCharge) > 0 && <p className="text-xs text-violet-600">AMC: {formatCurrency(p.amcCharge, '₹')}</p>}
                    </button>
                  ))}
                </div>
              </div>

              {/* Interval */}
              <div>
                <label className="text-sm font-medium block mb-2">Billing Interval</label>
                <div className="flex gap-2">
                  {(['MONTHLY', 'YEARLY'] as const).map((i) => (
                    <button key={i} onClick={() => setForm({ ...form, interval: i })}
                      className={cn('flex-1 py-2 rounded-xl border-2 text-sm font-medium transition-all',
                        form.interval === i ? 'border-primary bg-primary/5 text-primary' : 'border-border text-muted-foreground hover:border-primary/40'
                      )}>
                      {i === 'MONTHLY' ? 'Monthly' : 'Yearly'} {i === 'YEARLY' && Number(selectedPlan?.amcCharge) > 0 && '(+AMC)'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Price summary */}
              {selectedPlan && (
                <div className="bg-muted/50 rounded-xl p-4 space-y-1.5">
                  <Row label={`${selectedPlan.name} (${form.interval})`} value={formatCurrency(basePrice, '₹')} />
                  {amcAmount > 0 && <Row label="Annual Maintenance (AMC)" value={formatCurrency(amcAmount, '₹')} />}
                  {!current && Number(selectedPlan.otcCharge) > 0 && <Row label="One-Time Charge (OTC)" value={formatCurrency(selectedPlan.otcCharge, '₹')} className="text-blue-600" />}
                  <div className="border-t border-border pt-1.5 mt-1.5">
                    <Row label="Total Due" value={formatCurrency(total + (!current ? Number(selectedPlan.otcCharge) : 0), '₹')} bold />
                  </div>
                </div>
              )}

              {/* Payment */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-muted-foreground block mb-1">Payment Method</label>
                  <select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                    className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background">
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m.replace('_', ' ')}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground block mb-1">Reference / TxnID</label>
                  <input value={form.paymentReference} onChange={(e) => setForm({ ...form, paymentReference: e.target.value })}
                    placeholder="Optional" className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                </div>
                {(form.paymentMethod === 'CHEQUE' || form.paymentMethod === 'BANK_TRANSFER') && (
                  <div className="col-span-2">
                    <label className="text-xs font-medium text-muted-foreground block mb-1">Bank Name</label>
                    <input value={form.paymentBank} onChange={(e) => setForm({ ...form, paymentBank: e.target.value })}
                      placeholder="Bank name" className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                  </div>
                )}
                <div>
                  <label className="text-xs font-medium text-muted-foreground block mb-1">Grace Period (days)</label>
                  <input type="number" value={form.gracePeriodDays} onChange={(e) => setForm({ ...form, gracePeriodDays: e.target.value })}
                    min={0} max={30} className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                </div>
                <div className="col-span-2">
                  <label className="text-xs font-medium text-muted-foreground block mb-1">Notes</label>
                  <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    placeholder="Optional notes" className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                </div>
              </div>

              <Button className="w-full" loading={renewMutation.isPending || createSubMutation.isPending}
                onClick={() => current ? renewMutation.mutate() : createSubMutation.mutate()}>
                <RefreshCw className="h-4 w-4" />
                {current ? 'Renew Subscription' : 'Activate Subscription'}
              </Button>
            </div>
          )}

          {/* ── Referrals ── */}
          {tab === 'referrals' && (
            <div className="space-y-4">
              {/* Create referral */}
              <div className="rounded-xl border border-border p-4 space-y-3">
                <p className="text-sm font-semibold flex items-center gap-2"><Gift className="h-4 w-4 text-primary" />Create Referral Code</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-muted-foreground block mb-1">Discount Amount (₹)</label>
                    <input type="number" value={refForm.discountAmount} onChange={(e) => setRefForm({ ...refForm, discountAmount: e.target.value })}
                      placeholder="0" className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground block mb-1">OR Discount % </label>
                    <input type="number" value={refForm.discountPercent} onChange={(e) => setRefForm({ ...refForm, discountPercent: e.target.value })}
                      placeholder="0" min={0} max={100} className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground block mb-1">Referee Email (optional)</label>
                    <input type="email" value={refForm.refereeEmail} onChange={(e) => setRefForm({ ...refForm, refereeEmail: e.target.value })}
                      placeholder="prospect@example.com" className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground block mb-1">Expires On</label>
                    <input type="date" value={refForm.expiresAt} onChange={(e) => setRefForm({ ...refForm, expiresAt: e.target.value })}
                      className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background" />
                  </div>
                </div>
                <Button size="sm" loading={createReferralMutation.isPending} onClick={() => createReferralMutation.mutate()}>
                  <Plus className="h-3.5 w-3.5" />Generate Referral Code
                </Button>
              </div>

              {/* Referrals list */}
              {(referrals as Referral[]).length > 0 ? (
                <div className="rounded-xl border border-border overflow-hidden">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b border-border bg-muted/30 text-xs text-muted-foreground">
                      <th className="text-left px-4 py-2">Code</th>
                      <th className="text-left px-4 py-2 hidden sm:table-cell">Referee</th>
                      <th className="text-left px-4 py-2">Discount</th>
                      <th className="text-left px-4 py-2">Status</th>
                    </tr></thead>
                    <tbody className="divide-y divide-border">
                      {(referrals as Referral[]).map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-2 font-mono text-xs">{r.referralCode}</td>
                          <td className="px-4 py-2 text-xs text-muted-foreground hidden sm:table-cell">
                            {r.refereeBranch?.name ?? r.refereeEmail ?? '—'}
                          </td>
                          <td className="px-4 py-2 text-xs">
                            {Number(r.discountPercent) > 0 ? `${r.discountPercent}%` : formatCurrency(r.discountAmount, '₹')}
                          </td>
                          <td className="px-4 py-2">
                            <span className={cn('text-xs font-semibold', statusColors[r.status] ?? 'text-muted-foreground')}>{r.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-center text-sm text-muted-foreground py-8">No referrals created yet</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, className, bold }: { label: string; value: string; className?: string; bold?: boolean }) {
  return (
    <div className={cn('flex justify-between text-sm', className)}>
      <span className="text-muted-foreground">{label}</span>
      <span className={cn(bold ? 'font-bold text-base' : 'font-semibold')}>{value}</span>
    </div>
  );
}
