import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Wallet } from 'lucide-react';
import { expenseApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { formatCurrency, formatDate } from '@/lib/utils';

interface Expense { id: string; category: string; amount: number; mode: string; date: string; description?: string | null; reference?: string | null; user?: { name: string } | null }

const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); };
const today = () => new Date().toISOString().slice(0, 10);

/** Running costs (rent, salaries, utilities…) that feed net profit */
export function ExpensesCard() {
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const symbol = user?.branch?.symbol || '₹';
  const isAdmin = ['MASTER_ADMIN', 'BRANCH_ADMIN'].includes(user?.role || '');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [form, setForm] = useState({ category: 'Rent', amount: '', mode: 'CASH', date: today(), description: '', reference: '' });

  const { data } = useQuery({
    queryKey: ['expenses', from, to],
    queryFn: () => expenseApi.getAll({ from, to, limit: 200 }).then((r) => r.data),
  });
  const expenses: Expense[] = data?.data ?? [];
  const categories: string[] = data?.categories ?? ['Rent', 'Salaries', 'Electricity', 'Miscellaneous'];

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['expenses'] });
    qc.invalidateQueries({ queryKey: ['report-profit-loss'] });
  };
  const add = useMutation({
    mutationFn: () => expenseApi.create({ ...form, amount: parseFloat(form.amount) }),
    onSuccess: () => { refresh(); toast({ title: `${form.category} expense recorded`, variant: 'success' }); setForm({ ...form, amount: '', description: '', reference: '' }); },
    onError: (e: { response?: { data?: { message?: string } } }) => toast({ title: e.response?.data?.message || 'Could not save', variant: 'destructive' }),
  });
  const del = useMutation({
    mutationFn: (id: string) => expenseApi.delete(id),
    onSuccess: refresh,
    onError: (e: { response?: { data?: { message?: string } } }) => toast({ title: e.response?.data?.message || 'Could not delete', variant: 'destructive' }),
  });

  return (
    <Card>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <CardTitle className="text-sm flex items-center gap-2"><Wallet className="h-4 w-4 text-primary" />Expenses</CardTitle>
        <div className="flex items-center gap-2 text-xs">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 px-2 rounded-lg border border-input bg-background" />
          <span className="text-muted-foreground">to</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 px-2 rounded-lg border border-input bg-background" />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
          <div className="col-span-2 sm:col-span-1">
            <label className="block text-xs font-medium mb-1">Category</label>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="h-9 w-full rounded-lg border border-input bg-background px-2 text-sm">
              {categories.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <Input label="Amount *" type="number" min={0} step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <div>
            <label className="block text-xs font-medium mb-1">Paid by</label>
            <select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} className="h-9 w-full rounded-lg border border-input bg-background px-2 text-sm">
              {['CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE'].map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
          <Input label="Date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          <Input label="Note" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <Button loading={add.isPending} disabled={!(parseFloat(form.amount) > 0)} onClick={() => add.mutate()}><Plus className="h-4 w-4" />Add</Button>
        </div>

        <div className="flex flex-wrap gap-2">
          <span className="px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold">Total {formatCurrency(data?.summary?.total ?? 0, symbol)}</span>
          {(data?.summary?.byCategory ?? []).map((c: { category: string; amount: number }) => (
            <span key={c.category} className="px-3 py-1 rounded-full bg-muted text-xs">{c.category}: {formatCurrency(c.amount, symbol)}</span>
          ))}
        </div>

        <div className="border border-border rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                <th className="text-left px-3 py-2 font-medium">Date</th>
                <th className="text-left px-3 py-2 font-medium">Category</th>
                <th className="text-left px-3 py-2 font-medium hidden sm:table-cell">Note</th>
                <th className="text-right px-3 py-2 font-medium">Amount</th>
                {isAdmin && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {expenses.map((e) => (
                <tr key={e.id}>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">{formatDate(e.date)}</td>
                  <td className="px-3 py-2">{e.category}<span className="text-[11px] text-muted-foreground"> · {e.mode}</span></td>
                  <td className="px-3 py-2 text-muted-foreground hidden sm:table-cell">{e.description || '—'}{e.user ? <span className="text-[11px]"> · by {e.user.name}</span> : null}</td>
                  <td className="px-3 py-2 text-right font-semibold">{formatCurrency(Number(e.amount), symbol)}</td>
                  {isAdmin && (
                    <td className="px-3 py-2 text-right">
                      <button title="Delete" className="p-1 hover:text-destructive" onClick={() => { if (confirm('Delete this expense?')) del.mutate(e.id); }}><Trash2 className="h-4 w-4" /></button>
                    </td>
                  )}
                </tr>
              ))}
              {!expenses.length && <tr><td colSpan={5} className="text-center py-6 text-muted-foreground">No expenses in this period</td></tr>}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
