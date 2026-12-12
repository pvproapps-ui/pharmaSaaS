import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Users, Trash2, ChevronLeft, ChevronRight, Edit, HandCoins, History, BookOpen, MessageCircle, UserRound, FileUp } from 'lucide-react';
import { CustomerProfileModal } from '@/components/shared/CustomerProfileModal';
import { ContactImportModal } from '@/components/forms/ContactImportModal';
import { openWhatsApp, duesReminderMessage } from '@/lib/whatsapp';
import { customerApi, salePaymentApi } from '@/api';
import { Customer, SalePayment, SalePaymentMode } from '@/types';
import { CustomerForm } from '@/components/forms/CustomerForm';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { formatDate, formatCurrency, getInitials } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { CustomerLedgerModal } from '@/components/shared/CustomerLedgerModal';

// ── Credit Settlement Modal ───────────────────────────────────────────────────
function CreditSettlementModal({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '₹';
  const qc = useQueryClient();
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<SalePaymentMode>('CASH');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');

  const { data: paymentsData } = useQuery({
    queryKey: ['sale-payments', customer.id],
    queryFn: () => salePaymentApi.getByCustomer(customer.id).then((r) => r.data.data),
  });

  const collectMutation = useMutation({
    mutationFn: () => salePaymentApi.collect({
      customerId: customer.id,
      amount: parseFloat(amount),
      mode,
      reference: reference || null,
      notes: notes || null,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      qc.invalidateQueries({ queryKey: ['sale-payments', customer.id] });
      toast({ title: `Payment of ${formatCurrency(parseFloat(amount), symbol)} collected`, variant: 'success' });
      setAmount('');
      setReference('');
      setNotes('');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast({ title: 'Failed', description: err?.response?.data?.message, variant: 'destructive' });
    },
  });

  const due = Number(customer.ledger?.totalDue ?? 0);
  const payments: SalePayment[] = paymentsData ?? [];

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-card rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2"><HandCoins className="h-5 w-5 text-primary" /> Credit Settlement</h2>
            <p className="text-sm text-muted-foreground">{customer.name}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Outstanding Due</p>
            <p className="text-2xl font-bold text-destructive">{formatCurrency(due, symbol)}</p>
          </div>
        </div>

        {due > 0 && (
          <div className="bg-muted/50 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold">Collect Payment</h3>
            <div>
              <label className="text-xs font-medium text-muted-foreground block mb-1">Amount *</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">{symbol}</span>
                <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)}
                  min={0.01} step={0.01} max={due} placeholder={due.toFixed(2)}
                  className="w-full h-10 pl-7 pr-3 text-sm rounded-lg border border-input bg-background" />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground block mb-1">Payment Mode</label>
              <div className="grid grid-cols-5 gap-1">
                {(['CASH','UPI','CARD','CHEQUE','MIXED'] as SalePaymentMode[]).map((m) => (
                  <button key={m} onClick={() => setMode(m)}
                    className={`py-1.5 rounded-lg border text-xs font-medium transition-colors ${mode === m ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted'}`}>
                    {m}
                  </button>
                ))}
              </div>
            </div>
            {(mode === 'CHEQUE' || mode === 'UPI' || mode === 'CARD') && (
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1">Reference / Transaction ID</label>
                <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / Cheque No / Card last 4"
                  className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background" />
              </div>
            )}
            <div>
              <label className="text-xs font-medium text-muted-foreground block mb-1">Notes (optional)</label>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Remarks..."
                className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background" />
            </div>
            <Button className="w-full" loading={collectMutation.isPending}
              disabled={!amount || parseFloat(amount) <= 0 || parseFloat(amount) > due + 0.01}
              onClick={() => collectMutation.mutate()}>
              Collect {amount ? formatCurrency(parseFloat(amount), symbol) : 'Payment'}
            </Button>
          </div>
        )}

        {due <= 0 && (
          <div className="text-center py-4 text-emerald-600 font-medium">No outstanding dues</div>
        )}

        {/* Payment history */}
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
            <History className="h-4 w-4" /> Payment History
          </h3>
          {payments.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-3">No payments recorded</p>
          ) : (
            <div className="space-y-2">
              {payments.slice(0, 10).map((p) => (
                <div key={p.id} className="flex items-center justify-between p-3 bg-muted/30 rounded-xl">
                  <div>
                    <p className="text-sm font-medium">{formatCurrency(p.amount, symbol)}</p>
                    <p className="text-xs text-muted-foreground">{p.mode} · {p.collector?.name}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">{new Date(p.createdAt).toLocaleDateString('en-IN')}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <Button variant="outline" className="w-full" onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}

// ── Main Page ────────────────────────────────────────────────────────────────
export function CustomersPage() {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '₹';
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editCustomer, setEditCustomer] = useState<Customer | null>(null);
  const [creditCustomer, setCreditCustomer] = useState<Customer | null>(null);
  const [ledgerId, setLedgerId] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const canImport = ['MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'].includes(useAuthStore((s) => s.user?.role) || '');
  const isAdmin = ['MASTER_ADMIN', 'BRANCH_ADMIN'].includes(user?.role || '');

  const withDues = type === 'DUES';
  type CustomerList = { data: Customer[]; meta?: { total: number; page: number; limit: number; totalPages?: number } };
  const { data, isLoading } = useQuery<CustomerList>({
    queryKey: ['customers', { search, type, page }],
    queryFn: (): Promise<CustomerList> => withDues
      ? salePaymentApi.getPendingCredits().then((r) => {
          const all = (r.data.data || []).filter((c: Customer) => !search || c.name.toLowerCase().includes(search.toLowerCase()) || (c.contact || '').includes(search));
          return { data: all, meta: { total: all.length, page: 1, limit: all.length, totalPages: 1 } };
        })
      : customerApi.getAll({ search: search || undefined, type: withDues ? undefined : type || undefined, page, limit: 20 }).then((r) => r.data as unknown as CustomerList),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => customerApi.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['customers'] }); toast({ title: 'Customer deleted', variant: 'success' }); },
    onError: (err: { response?: { data?: { message?: string } } }) => toast({ title: err.response?.data?.message || 'Could not delete customer', variant: 'destructive' }),
  });

  const customers: Customer[] = data?.data || [];
  const meta = data?.meta;

  return (
    <>
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Customers</h1>
            <p className="text-sm text-muted-foreground">{meta?.total || 0} customers</p>
          </div>
          <div className="flex gap-2">
            {canImport && <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}><FileUp className="h-3.5 w-3.5" />Import</Button>}
            <Button size="sm" onClick={() => { setEditCustomer(null); setFormOpen(true); }}>
              <Plus className="h-3.5 w-3.5" />Add Customer
            </Button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search customers..."
              className="w-full h-9 pl-8 pr-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring" />
          </div>
          <select value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}
            className="h-9 px-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring">
            <option value="">All Types</option>
            <option value="REGULAR">Regular</option>
            <option value="WHOLESALE">Wholesale</option>
            <option value="DUES">With pending dues</option>
          </select>
        </div>

        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm table-sticky-actions">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Customer</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Type</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Contact</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden md:table-cell">Total</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden md:table-cell">Due</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden lg:table-cell">Since</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isLoading
                    ? Array.from({ length: 8 }).map((_, i) => (
                        <tr key={i}>{Array.from({ length: 7 }).map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-muted rounded animate-pulse" /></td>)}</tr>
                      ))
                    : customers.map((c) => {
                        const due = Number(c.ledger?.totalDue ?? 0);
                        return (
                          <tr key={c.id} className={`transition-colors ${due > 0 ? 'bg-red-50/30 dark:bg-red-900/10 hover:bg-red-50/50' : 'hover:bg-muted/30'}`}>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                {c.image ? (
                                  <img src={`/uploads/${c.image}`} alt="" className="w-8 h-8 rounded-full object-cover" />
                                ) : (
                                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold text-primary">
                                    {getInitials(c.name)}
                                  </div>
                                )}
                                <div>
                                  <p className="font-medium">{c.name}</p>
                                  {c.pharmacyName && <p className="text-xs text-muted-foreground">{c.pharmacyName}</p>}
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-center">
                              <Badge variant={c.type === 'WHOLESALE' ? 'default' : 'secondary'}>{c.type}</Badge>
                            </td>
                            <td className="px-4 py-3 text-muted-foreground hidden sm:table-cell">{c.contact || '—'}</td>
                            <td className="px-4 py-3 text-right hidden md:table-cell">{formatCurrency(Number(c.ledger?.totalBalance || 0), symbol)}</td>
                            <td className="px-4 py-3 text-right hidden md:table-cell">
                              {due > 0
                                ? <span className="text-destructive font-medium">{formatCurrency(due, symbol)}</span>
                                : <span className="text-muted-foreground">—</span>}
                            </td>
                            <td className="px-4 py-3 text-right text-xs text-muted-foreground hidden lg:table-cell">{formatDate(c.createdAt)}</td>
                            <td className="px-4 py-3 text-center">
                              <div className="flex items-center justify-center gap-1">
                                {due > 0 && (
                                  <button title="Send dues reminder on WhatsApp" aria-label="Send dues reminder on WhatsApp"
                                    onClick={() => openWhatsApp(duesReminderMessage({ name: c.name, shop: user?.branch?.name || 'our pharmacy', due, symbol }), c.contact)}
                                    className="p-1 rounded hover:bg-emerald-100 hover:text-emerald-600 text-emerald-600 transition-colors">
                                    <MessageCircle className="h-4 w-4" />
                                  </button>
                                )}
                                {due > 0 && (
                                  <button onClick={() => setCreditCustomer(c)} className="p-1 rounded hover:bg-emerald-100 hover:text-emerald-600 text-muted-foreground transition-colors" title="Collect payment">
                                    <HandCoins className="h-4 w-4" />
                                  </button>
                                )}
                                <button className="p-1 hover:text-primary" title="Profile, consent, loyalty & reminders" onClick={() => setProfileId(c.id)}>
                                  <UserRound className="h-4 w-4" />
                                </button>
                                <button className="p-1 hover:text-primary" title="Account statement" onClick={() => setLedgerId(c.id)}>
                                  <BookOpen className="h-4 w-4" />
                                </button>
                                <button className="p-1 hover:text-primary" title="Edit" onClick={() => { setEditCustomer(c); setFormOpen(true); }}>
                                  <Edit className="h-4 w-4" />
                                </button>
                                {isAdmin && (
                                  <button title="Delete" onClick={() => { if (confirm('Delete customer?')) deleteMutation.mutate(c.id); }} className="p-1 hover:text-destructive">
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                  }
                  {!isLoading && customers.length === 0 && (
                    <tr><td colSpan={7} className="text-center py-12 text-muted-foreground"><Users className="h-12 w-12 mx-auto mb-3 opacity-30" /><p>No customers found</p></td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {meta && meta.totalPages && meta.totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-border">
                <p className="text-xs text-muted-foreground">Page {page} of {meta.totalPages}</p>
                <div className="flex gap-1">
                  <Button variant="outline" size="icon" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}><ChevronLeft className="h-4 w-4" /></Button>
                  <Button variant="outline" size="icon" onClick={() => setPage(p => p + 1)} disabled={page >= (meta.totalPages ?? 1)}><ChevronRight className="h-4 w-4" /></Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <CustomerForm
        open={formOpen}
        onClose={() => { setFormOpen(false); setEditCustomer(null); }}
        customer={editCustomer}
      />

      <CustomerLedgerModal customerId={ledgerId} onClose={() => setLedgerId(null)} />
      <CustomerProfileModal customerId={profileId} onClose={() => setProfileId(null)} />
      <ContactImportModal kind="customers" open={importOpen} onClose={() => setImportOpen(false)} />

      {creditCustomer && (
        <CreditSettlementModal
          customer={creditCustomer}
          onClose={() => { setCreditCustomer(null); }}
        />
      )}
    </>
  );
}
