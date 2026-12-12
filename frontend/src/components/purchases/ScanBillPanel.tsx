import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Loader2, Sparkles, AlertTriangle, Search, Plus, CheckCircle2, Landmark } from 'lucide-react';
import api from '@/api/client';
import { medicineApi, catalogApi, nationalDrugApi } from '@/api';
import { CompositionPicker, CompositionRef } from '@/components/catalog/CompositionPicker';
import { apiError, toastError } from '@/components/shared/PageBits';
import { Medicine, Supplier } from '@/types';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { formatCurrency } from '@/lib/utils';

export interface ScannedLine {
  name: string;
  pack?: string | null;
  hsn: string | null;
  batchNo: string | null;
  expiry: string | null;
  qty: number;
  freeQty: number;
  mrp: number | null;
  rate: number;
  discountPercent: number;
  gstPercent: number | null;
  amount: number | null;
  match: (Medicine & { score: number }) | null;
  alternatives: (Medicine & { score: number })[];
  /** Words to look this line up by in the national list (photo misreads corrected) */
  searchHint?: string;
}

export interface ScannedBill {
  scanId?: string;
  warnings?: { level: 'error' | 'warning'; line?: number; message: string }[];
  /** Lines not in this pharmacy's list that were found in the national drug list and added */
  autoAdded?: { line: number; billName: string; medicineName: string; source: 'national' | 'new' }[];
  blocking?: boolean;
  method?: string;
  supplier: Pick<Supplier, 'id' | 'name' | 'gstNumber'> | null;
  supplierName: string | null;
  supplierGstin: string | null;
  invoiceNo: string | null;
  invoiceDate: string | null;
  billTotal: number | null;
  /** Discount on the invoice value (amount, before GST) and round off, when printed */
  billDiscount?: number | null;
  roundOff?: number | null;
  notes: string | null;
  items: ScannedLine[];
}

type PickMode = 'mine' | 'master' | 'national' | 'new';
interface MasterHit { id: string; brandName: string; form: string | null; packSize: string | null; manufacturer: string | null; composition: { name: string } | null; myMedicineId: string | null }
interface NationalHit { medicineSctid: string; medicineName: string; manufacturer: string | null; genericName: string | null; inMyList: boolean }

const MODES: { value: PickMode; label: string }[] = [
  { value: 'mine', label: 'My medicines' },
  { value: 'master', label: 'Product Master' },
  { value: 'national', label: 'National list' },
  { value: 'new', label: 'New' },
];
const chip = 'px-2 py-1 rounded-full text-[11px] border border-border bg-background hover:border-primary hover:text-primary disabled:opacity-50 text-left';
const fieldCls = 'h-8 w-full rounded-lg border border-input bg-background px-2 text-sm';

/** Creates a medicine in this pharmacy's list from what the bill line says */
function NewFromLine({ line, onCreated }: { line: ScannedLine; onCreated: (id: string) => Promise<void> }) {
  const [name, setName] = useState(line.name.trim());
  const [composition, setComposition] = useState<CompositionRef | null>(null);
  const [form, setForm] = useState('');
  const [hsn, setHsn] = useState(line.hsn ?? '');
  const [gst, setGst] = useState(line.gstPercent != null ? String(line.gstPercent) : '');
  const [mrp, setMrp] = useState(line.mrp != null ? String(line.mrp) : '');
  const [schedule, setSchedule] = useState('OTC');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (name.trim().length < 2) return toast({ title: 'Enter the medicine name', variant: 'destructive' });
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('productName', name.trim());
      fd.append('tradePrice', String(line.rate || 0));
      fd.append('mrp', mrp || '0');
      fd.append('schedule', schedule);
      if (composition) fd.append('compositionId', composition.id);
      if (form.trim()) fd.append('form', form.trim());
      if (hsn.trim()) fd.append('hsnCode', hsn.trim());
      if (gst) fd.append('gstRate', gst);
      const { data } = await medicineApi.create(fd);
      await onCreated(data.data.id);
    } catch (e) {
      toastError(e, 'Could not add the medicine');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-2 rounded-lg border border-border bg-background p-2">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <label className="col-span-2 text-[11px] text-muted-foreground">Name<input value={name} onChange={(e) => setName(e.target.value)} className={fieldCls} /></label>
        <label className="text-[11px] text-muted-foreground">Form<input value={form} onChange={(e) => setForm(e.target.value)} placeholder="Tablet" className={fieldCls} /></label>
        <label className="text-[11px] text-muted-foreground">Schedule
          <select value={schedule} onChange={(e) => setSchedule(e.target.value)} className={fieldCls}>
            {['OTC', 'G', 'H', 'H1', 'X', 'NARCOTIC'].map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-muted-foreground">HSN<input value={hsn} onChange={(e) => setHsn(e.target.value)} className={fieldCls} /></label>
        <label className="text-[11px] text-muted-foreground">GST %<input value={gst} onChange={(e) => setGst(e.target.value)} inputMode="decimal" className={fieldCls} /></label>
        <label className="text-[11px] text-muted-foreground">MRP<input value={mrp} onChange={(e) => setMrp(e.target.value)} inputMode="decimal" className={fieldCls} /></label>
        <label className="text-[11px] text-muted-foreground">Rate (bill)<input value={line.rate} readOnly className={`${fieldCls} bg-muted`} /></label>
      </div>
      <CompositionPicker value={composition} onChange={setComposition} />
      <Button type="button" size="sm" loading={saving} onClick={() => void save()}><Plus className="h-3.5 w-3.5" />Add to my medicines &amp; this bill</Button>
    </div>
  );
}

/**
 * Picks a medicine for a bill line that couldn't be matched: from this pharmacy's
 * list, the Product Master, the national drug codes, or a new one made from the line.
 */
function UnmatchedLine({ line, onPick }: { line: ScannedLine; onPick: (m: Medicine) => void }) {
  const qc = useQueryClient();
  // Nothing close in this pharmacy's list: start on the national list, searching the corrected name
  const [mode, setMode] = useState<PickMode>(line.searchHint && !line.alternatives.length ? 'national' : 'mine');
  const [term, setTerm] = useState(line.searchHint ?? line.name.split(/\s+/)[0] ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const q = term.trim();
  const { data: results = [] } = useQuery({
    queryKey: ['scan-pick', q],
    queryFn: () => medicineApi.getAll({ search: q, limit: 5, activeOnly: true }).then((r) => r.data.data as Medicine[]),
    enabled: mode === 'mine' && q.length >= 2,
  });
  const { data: masters = [], isFetching: loadingMaster } = useQuery({
    queryKey: ['scan-pick-master', q],
    queryFn: () => catalogApi.products({ search: q, limit: 8 }).then((r) => r.data.data as MasterHit[]),
    enabled: mode === 'master' && q.length >= 2,
  });
  const { data: national, isFetching: loadingNational, error: nationalError } = useQuery({
    queryKey: ['scan-pick-national', q], retry: false,
    queryFn: () => nationalDrugApi.search(q).then((r) => r.data as { data: NationalHit[]; meta: { attribution: string } }),
    enabled: mode === 'national' && q.length >= 3,
  });
  const options = [...line.alternatives, ...results.filter((r) => !line.alternatives.some((a) => a.id === r.id))].slice(0, 6);

  /** Loads the full medicine by id and puts it on the bill */
  const pickById = async (id: string) => {
    const { data } = await medicineApi.getById(id);
    qc.invalidateQueries({ queryKey: ['medicines'] });
    onPick(data.data);
  };
  const run = async (key: string, fn: () => Promise<string | null | undefined>, fail: string) => {
    setBusy(key);
    try {
      const id = await fn();
      if (!id) throw new Error(fail);
      await pickById(id);
    } catch (e) {
      toastError(e, fail);
    } finally {
      setBusy(null);
    }
  };
  const adoptMaster = (p: MasterHit) => run(p.id, async () => {
    if (p.myMedicineId) return p.myMedicineId;
    const d = (await catalogApi.adopt([p.id])).data.data as { added: { medicineId: string }[]; skipped: { reason: string; medicineId?: string }[] };
    if (!d.added[0] && !d.skipped[0]?.medicineId) throw new Error(d.skipped[0]?.reason ?? 'Could not add it');
    return d.added[0]?.medicineId ?? d.skipped[0]?.medicineId;
  }, 'Could not add it from the Product Master');
  const importNational = (h: NationalHit) => run(h.medicineSctid, async () => {
    const d = (await nationalDrugApi.import([h.medicineSctid], true)).data.data as { medicines: { medicineId: string }[]; failed: { reason: string }[] };
    if (!d.medicines[0]) throw new Error(d.failed[0]?.reason ?? 'Could not add it');
    return d.medicines[0].medicineId;
  }, 'Could not add it from the national list');

  return (
    <li className="rounded-xl border border-amber-300 bg-amber-50/60 dark:bg-amber-900/10 p-2.5 space-y-2">
      <p className="text-sm font-medium flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5 text-amber-600" />“{line.name}” <span className="text-xs text-muted-foreground">× {line.qty}{line.freeQty ? ` + ${line.freeQty} free` : ''}</span></p>
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Where to find this medicine">
        {MODES.map((m) => (
          <button key={m.value} type="button" role="tab" aria-selected={mode === m.value} onClick={() => setMode(m.value)}
            className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${mode === m.value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}>
            {m.label}
          </button>
        ))}
      </div>
      {mode !== 'new' && (
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder={mode === 'national' ? 'Brand or salt (3+ letters)…' : 'Find the medicine…'} className="w-full h-8 pl-8 pr-2 text-sm rounded-lg border border-input bg-background" />
        </div>
      )}

      {mode === 'mine' && (
        <div className="flex flex-wrap gap-1.5">
          {options.map((o) => (
            <button key={o.id} type="button" onClick={() => onPick(o)} className={chip}>
              {o.productName}{o.strength ? ` ${o.strength}` : ''}
            </button>
          ))}
          {!options.length && <span className="text-[11px] text-muted-foreground">Not in your medicines — try the Product Master or national list, or add it as new.</span>}
        </div>
      )}

      {mode === 'master' && (
        <div className="flex flex-wrap gap-1.5">
          {masters.map((p) => (
            <button key={p.id} type="button" disabled={!!busy} onClick={() => void adoptMaster(p)} className={chip} title={p.composition?.name ?? undefined}>
              {busy === p.id ? <Loader2 className="inline h-3 w-3 animate-spin mr-1" /> : p.myMedicineId ? <CheckCircle2 className="inline h-3 w-3 text-emerald-600 mr-1" /> : <Plus className="inline h-3 w-3 mr-1" />}
              {p.brandName}{p.form ? ` · ${p.form}` : ''}{p.packSize ? ` · ${p.packSize}` : ''}
            </button>
          ))}
          {!masters.length && <span className="text-[11px] text-muted-foreground">{loadingMaster ? 'Searching…' : q.length < 2 ? 'Type to search.' : `Nothing in the Product Master for “${q}”.`}</span>}
        </div>
      )}

      {mode === 'national' && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {(national?.data ?? []).slice(0, 10).map((h) => (
              <button key={h.medicineSctid} type="button" disabled={!!busy} onClick={() => void importNational(h)} className={chip} title={[h.manufacturer, h.genericName].filter(Boolean).join(' · ') || undefined}>
                {busy === h.medicineSctid ? <Loader2 className="inline h-3 w-3 animate-spin mr-1" /> : h.inMyList ? <CheckCircle2 className="inline h-3 w-3 text-emerald-600 mr-1" /> : <Plus className="inline h-3 w-3 mr-1" />}
                {h.medicineName}{h.manufacturer ? ` · ${h.manufacturer}` : ''}
              </button>
            ))}
            {!national?.data.length && (
              <span className="text-[11px] text-muted-foreground">
                {nationalError ? apiError(nationalError, 'The national drug database is not reachable right now.') : loadingNational ? 'Searching…' : q.length < 3 ? 'Type at least 3 letters.' : `Nothing found for “${q}”.`}
              </span>
            )}
          </div>
          <p className="text-[10px] text-muted-foreground flex gap-1"><Landmark className="h-3 w-3 flex-shrink-0 mt-px" />{national?.meta.attribution ?? 'Drug names and compositions: Common Drug Codes for India, NRCeS (C-DAC Pune), CC BY 4.0. Contains SNOMED CT® content used under licence.'}</p>
        </>
      )}

      {mode === 'new' && <NewFromLine line={line} onCreated={(id) => pickById(id).catch((e) => { toastError(e); })} />}
    </li>
  );
}

/**
 * "Scan bill" for New Purchase: photo/PDF → AI → prefilled purchase lines.
 * `onApply` receives each matched line; unmatched ones stay here until picked.
 */
export function ScanBillPanel({ onHeader, onLine, symbol, onSave, saving, canSave, saveHint, total, supplierId, lineCount }: {
  /** Why saving is not possible yet */
  saveHint?: string | null;
  /** Lines now on the purchase form, to check none of the bill's lines went missing */
  lineCount?: number;
  /** Supplier already chosen on the form: used when the bill itself names none (CSV exports) */
  supplierId?: string | null;
  onHeader: (b: ScannedBill) => void;
  onLine: (medicine: Medicine, line: ScannedLine) => void;
  symbol: string;
  /** Saves the purchase as filled in — offered here once every line is matched */
  onSave?: () => void;
  saving?: boolean;
  canSave?: boolean;
  total?: number;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [bill, setBill] = useState<ScannedBill | null>(null);
  const [pending, setPending] = useState<ScannedLine[]>([]);

  const { data: status } = useQuery({
    queryKey: ['scan-bill-status'],
    queryFn: () => api.get('/purchases/scan-bill/status').then((r) => r.data.data as { enabled: boolean }),
    staleTime: 600_000,
  });

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('bill', file);
      if (supplierId) fd.append('supplierId', supplierId);
      const { data } = await api.post('/purchases/scan-bill', fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 180_000 });
      const b = data.data as ScannedBill;
      setBill(b);
      onHeader(b);
      b.items.filter((i) => i.match).forEach((i) => onLine(i.match!, i));
      setPending(b.items.filter((i) => !i.match));
      const matched = b.items.filter((i) => i.match).length;
      const fromNational = b.autoAdded?.filter((a) => a.source === 'national').length ?? 0;
      const created = b.autoAdded?.filter((a) => a.source === 'new').length ?? 0;
      const extra = [fromNational ? `${fromNational} from the national list` : '', created ? `${created} new products created` : ''].filter(Boolean).join(', ');
      toast({ title: `Read ${b.items.length} lines — ${matched} matched${extra ? ` (${extra})` : ''}`, description: b.items.length - matched ? 'Pick medicines for the remaining lines below.' : 'Check the lines, then save.', variant: 'success' });
    } catch (e) {
      toast({ title: (e as { response?: { data?: { message?: string } } }).response?.data?.message || 'Could not read the bill', variant: 'destructive' });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  if (!status?.enabled) return null;

  return (
    <div className="rounded-2xl border border-primary/30 bg-card p-4 space-y-3">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white" style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)' }}>
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-sm">Read supplier invoice</p>
          <p className="text-xs text-muted-foreground">Upload the supplier's PDF, Excel/CSV or a photo — items, HSN, batch, expiry, qty and rates are filled in for you to check.</p>
        </div>
        <input ref={fileRef} type="file" accept="image/*,application/pdf,.csv,.xlsx" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
        <Button type="button" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          {busy ? 'Reading invoice…' : bill ? 'Read another' : 'Upload invoice'}
        </Button>
      </div>

      {bill && (
        <div className="text-xs space-y-1">
          <p className="text-muted-foreground">
            {bill.supplier?.name ?? bill.supplierName ?? <span className="text-amber-700 dark:text-amber-400">Supplier not on the file — choose it in the Supplier box</span>}{bill.supplierGstin ? ` · GSTIN ${bill.supplierGstin}` : ''}
            {!bill.supplier && bill.supplierName && <span className="text-amber-700 dark:text-amber-400"> — new supplier, added when you save</span>}
            {bill.invoiceNo ? ` · Invoice ${bill.invoiceNo}` : ''}{bill.billTotal != null ? ` · Bill total ${formatCurrency(bill.billTotal, symbol)}` : ''}
          </p>
          {bill.method && (
            <p className={bill.method === 'local:ocr' ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-emerald-700'}>
              {bill.method === 'local:pdf-text' ? 'Read exactly from the PDF text.' : bill.method === 'local:sheet' ? 'Read exactly from the spreadsheet.' : bill.method === 'local:ocr' ? 'Read from a photo/scan with OCR — compare every line with the paper bill.' : 'Read with AI — check the lines before saving.'}
            </p>
          )}
          {bill.notes && <p className="text-amber-700 dark:text-amber-400">Note: {bill.notes}</p>}
          {!!bill.autoAdded?.length && (
            <ul className="mt-2 space-y-1" aria-label="Added to your medicines">
              {bill.autoAdded.map((a) => (
                <li key={a.line} className="flex gap-1.5 text-emerald-700 dark:text-emerald-400">
                  {a.source === 'new'
                    ? <><Plus className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />Line {a.line} “{a.billName}” — created as a new product from the bill (check its schedule if it needs a prescription)</>
                    : <><Landmark className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />Line {a.line} “{a.billName}” → {a.medicineName} — added to your medicines from the national list</>}
                </li>
              ))}
            </ul>
          )}
          {!!bill.warnings?.length && (
            <ul className="mt-2 space-y-1" aria-label="Checks on this bill">
              {bill.warnings.map((w, i) => (
                <li key={i} className={`flex gap-1.5 ${w.level === 'error' ? 'text-red-600' : 'text-amber-700 dark:text-amber-400'}`}>
                  <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />{w.message}
                </li>
              ))}
            </ul>
          )}
          {bill.blocking && <p className="font-semibold text-red-600">Fix the items marked in red before saving — they will be refused.</p>}
        </div>
      )}

      {pending.length > 0 && (
        <ul className="space-y-2">
          {pending.map((l, i) => (
            <UnmatchedLine key={`${l.name}-${i}`} line={l} onPick={(m) => { onLine(m, l); setPending((p) => p.filter((x) => x !== l)); }} />
          ))}
        </ul>
      )}
      {bill && !pending.length && (
        <div className="flex items-center justify-between gap-3 flex-wrap rounded-xl border border-emerald-300 bg-emerald-50/60 dark:bg-emerald-900/10 px-3 py-2">
          {lineCount != null && lineCount !== bill.items.length ? (
          <p className="text-xs text-amber-700 dark:text-amber-400 flex items-center gap-1.5 font-medium">
            <AlertTriangle className="h-3.5 w-3.5" />The bill has {bill.items.length} lines but the purchase below has {lineCount} — check before saving
          </p>
          ) : (
          <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5" />All {bill.items.length} lines are on the purchase below
            {total != null && <> · total {formatCurrency(total, symbol)}{bill.billTotal != null ? ` (bill says ${formatCurrency(bill.billTotal, symbol)})` : ''}</>}
          </p>
          )}
          {onSave && (
            <div className="flex items-center gap-2 flex-wrap justify-end">
              {(saveHint || bill.blocking) && <span className="text-xs font-medium text-amber-700 dark:text-amber-400">{saveHint ?? 'Fix the lines marked in red first.'}</span>}
              <Button type="button" loading={saving} disabled={!canSave || !!bill.blocking} onClick={onSave}>
                <CheckCircle2 className="h-4 w-4" />Save purchase
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
