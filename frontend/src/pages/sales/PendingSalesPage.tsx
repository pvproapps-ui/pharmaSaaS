import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CheckCheck, ClipboardCheck, Edit, Mic, Trash2, AlertTriangle } from 'lucide-react';
import { pendingSaleApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { DraftLineEditor } from '@/components/quick-sale/DraftLineEditor';
import { CatalogMatch, DraftLine, medLabel } from '@/components/quick-sale/types';
import { useTranslation } from 'react-i18next';

interface PendingItem { id: string; spokenText: string; qty: number; medicineId?: string | null; medicine?: CatalogMatch | null }
interface PendingSale {
  id: string; transcript: string; status: 'PENDING' | 'CONFIRMED' | 'DISCARDED'; createdAt: string; confirmedAt?: string | null; notes?: string | null;
  createdBy?: { name: string } | null; confirmedBy?: { name: string } | null; sale?: { id: string; invoiceNo: string; totalAmount: number } | null;
  items: PendingItem[]; estimate?: number | null; problem?: string | null;
}

type Status = 'PENDING' | 'CONFIRMED' | 'DISCARDED';
const errMsg = (e: unknown) => (e as { response?: { data?: { message?: string } } }).response?.data?.message || 'Action failed';

/** End-of-day review of quick (voice) sale notes: correct, acknowledge, or discard */
export function PendingSalesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const [status, setStatus] = useState<Status>('PENDING');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState('CASH');
  const [editing, setEditing] = useState<{ id: string; lines: DraftLine[] } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['pending-sales', status],
    queryFn: () => pendingSaleApi.getAll(status).then((r) => r.data),
  });
  const list: PendingSale[] = data?.data ?? [];
  const pendingCount: number = data?.meta?.pendingCount ?? 0;
  const readyIds = list.filter((p) => p.status === 'PENDING' && !p.problem).map((p) => p.id);
  const totalReady = list.filter((p) => readyIds.includes(p.id)).reduce((t, p) => t + Number(p.estimate ?? 0), 0);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['pending-sales'] });
    qc.invalidateQueries({ queryKey: ['pending-sales-count'] });
    qc.invalidateQueries({ queryKey: ['sales'] });
    qc.invalidateQueries({ queryKey: ['medicines'] });
  };

  const confirmOne = useMutation({
    mutationFn: (id: string) => pendingSaleApi.confirm(id, mode),
    onSuccess: (res) => { refresh(); toast({ title: `Billed as ${res.data.data.invoiceNo}`, description: formatCurrency(Number(res.data.data.totalAmount), symbol), variant: 'success' }); },
    onError: (e) => toast({ title: errMsg(e), variant: 'destructive' }),
  });
  const confirmMany = useMutation({
    mutationFn: (ids?: string[]) => pendingSaleApi.confirmAll(ids, mode),
    onSuccess: (res) => {
      refresh();
      setSelected(new Set());
      const { confirmed, failed } = res.data.data as { confirmed: unknown[]; failed: { reason: string }[] };
      toast({
        title: `${confirmed.length} note${confirmed.length === 1 ? '' : 's'} billed`,
        description: failed.length ? `${failed.length} need attention: ${failed[0].reason}` : undefined,
        variant: failed.length ? 'destructive' : 'success',
      });
    },
    onError: (e) => toast({ title: errMsg(e), variant: 'destructive' }),
  });
  const discard = useMutation({
    mutationFn: (id: string) => pendingSaleApi.discard(id),
    onSuccess: () => { refresh(); toast({ title: 'Note discarded', variant: 'success' }); },
    onError: (e) => toast({ title: errMsg(e), variant: 'destructive' }),
  });
  const saveEdit = useMutation({
    mutationFn: () => pendingSaleApi.update(editing!.id, {
      items: editing!.lines.map((l) => ({ spokenText: l.spokenText, medicineId: l.medicine?.id ?? null, qty: l.qty })),
    }),
    onSuccess: () => { refresh(); setEditing(null); toast({ title: 'Note updated', variant: 'success' }); },
    onError: (e) => toast({ title: errMsg(e), variant: 'destructive' }),
  });

  const startEdit = (p: PendingSale) => setEditing({
    id: p.id,
    lines: p.items.map((i) => ({ spokenText: i.spokenText, qty: i.qty, medicine: i.medicine ?? null, options: i.medicine ? [i.medicine] : [] })),
  });

  const toggle = (id: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" />{t('pending.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('pending.subtitle')}</p>
        </div>
        {status === 'PENDING' && readyIds.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <select aria-label="Payment mode" value={mode} onChange={(e) => setMode(e.target.value)} className="h-9 px-2 rounded-lg border border-input bg-background text-sm">
              <option value="CASH">{t('pending.paidCash')}</option>
              <option value="UPI">{t('pending.paidUpi')}</option>
              <option value="CARD">{t('pending.paidCard')}</option>
            </select>
            {selected.size > 0 ? (
              <Button size="sm" loading={confirmMany.isPending} onClick={() => confirmMany.mutate([...selected])}>
                <CheckCheck className="h-4 w-4" />{t('pending.ackSelected')} ({selected.size})
              </Button>
            ) : (
              <Button size="sm" loading={confirmMany.isPending}
                onClick={() => { if (confirm(`Bill all ${readyIds.length} ready notes (${formatCurrency(totalReady, symbol)})?`)) confirmMany.mutate(readyIds); }}>
                <CheckCheck className="h-4 w-4" />{t('pending.ackAll')} ({readyIds.length})
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="flex gap-2 flex-wrap">
        {(['PENDING', 'CONFIRMED', 'DISCARDED'] as Status[]).map((s) => (
          <button key={s} onClick={() => { setStatus(s); setSelected(new Set()); }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border ${status === s ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:bg-muted bg-card'}`}>
            {s === 'PENDING' ? `${t('pending.tabPending')} (${pendingCount})` : s === 'CONFIRMED' ? t('pending.tabDone') : t('pending.tabDiscarded')}
          </button>
        ))}
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {!isLoading && list.length === 0 && (
        <Card><CardContent className="py-12 text-center text-muted-foreground">
          <Mic className="h-10 w-10 mx-auto mb-3 opacity-30" />
          {status === 'PENDING' ? <p>{t('pending.empty')}</p> : <p>—</p>}
        </CardContent></Card>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        {list.map((p) => {
          const isEditing = editing?.id === p.id;
          return (
            <Card key={p.id} className={p.problem && p.status === 'PENDING' ? 'border-amber-300 dark:border-amber-700' : ''}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start gap-3">
                  {p.status === 'PENDING' && !p.problem && (
                    <input type="checkbox" aria-label="Select note" className="mt-1 h-4 w-4" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium italic">“{p.transcript}”</p>
                    <p className="text-[11px] text-muted-foreground">{formatDateTime(p.createdAt)} · {t('pending.notedBy')} {p.createdBy?.name ?? '—'}</p>
                  </div>
                  {p.status === 'PENDING' && p.estimate != null && <span className="text-base font-bold whitespace-nowrap">{formatCurrency(Number(p.estimate), symbol)}</span>}
                  {p.status === 'CONFIRMED' && p.sale && <Link to={`/sales/${p.sale.id}`} className="text-xs font-mono text-primary hover:underline whitespace-nowrap">{p.sale.invoiceNo}</Link>}
                  {p.status === 'DISCARDED' && <Badge variant="secondary">Discarded</Badge>}
                </div>

                {isEditing ? (
                  <div className="space-y-2">
                    {editing.lines.map((l, i) => (
                      <DraftLineEditor key={i} line={l} symbol={symbol}
                        onChange={(nl) => setEditing((e) => e && { ...e, lines: e.lines.map((x, j) => (j === i ? nl : x)) })}
                        onRemove={() => setEditing((e) => e && { ...e, lines: e.lines.filter((_, j) => j !== i) })} />
                    ))}
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                      <Button size="sm" disabled={!editing.lines.length} loading={saveEdit.isPending} onClick={() => saveEdit.mutate()}>Save changes</Button>
                    </div>
                  </div>
                ) : (
                  <ul className="divide-y divide-border rounded-xl border border-border">
                    {p.items.map((i) => (
                      <li key={i.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                        {i.medicine
                          ? <span className="truncate">{medLabel(i.medicine)}</span>
                          : <span className="text-amber-700 dark:text-amber-400 flex items-center gap-1 truncate"><AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />“{i.spokenText}” — {t('pending.notMatched')}</span>}
                        <span className="font-semibold whitespace-nowrap">× {i.qty}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {p.status === 'PENDING' && p.problem && !isEditing && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    {p.problem}
                    {p.problem.includes('prescription') && <> — <Link to="/sales/new" className="underline">open POS</Link>, then discard this note.</>}
                  </p>
                )}

                {p.status === 'PENDING' && !isEditing && (
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button size="sm" variant="outline" className="text-destructive" onClick={() => { if (confirm('Discard this note? No sale will be recorded.')) discard.mutate(p.id); }}>
                      <Trash2 className="h-3.5 w-3.5" />{t('common.discard')}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => startEdit(p)}><Edit className="h-3.5 w-3.5" />{t('common.edit')}</Button>
                    <Button size="sm" disabled={!!p.problem} loading={confirmOne.isPending && confirmOne.variables === p.id} onClick={() => confirmOne.mutate(p.id)}>
                      <CheckCheck className="h-3.5 w-3.5" />{t('common.acknowledge')}
                    </Button>
                  </div>
                )}
                {p.status !== 'PENDING' && (
                  <p className="text-[11px] text-muted-foreground">
                    {p.status === 'CONFIRMED' ? 'Acknowledged' : 'Discarded'} by {p.confirmedBy?.name ?? '—'}{p.confirmedAt ? ` · ${formatDateTime(p.confirmedAt)}` : ''}
                    {p.sale ? ` · ${formatCurrency(Number(p.sale.totalAmount), symbol)}` : ''}
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
