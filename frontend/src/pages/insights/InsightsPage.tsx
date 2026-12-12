import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles, Send, RefreshCw, CheckCircle2, EyeOff, Eye, Lightbulb } from 'lucide-react';
import { insightApi, assistantApi } from '@/api';
import { formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader, Panel, PillTabs, Empty, toastError } from '@/components/shared/PageBits';
import { toast } from '@/hooks/use-toast';

interface Insight { id: string; kind: string; severity: 'HIGH' | 'MEDIUM' | 'LOW'; title: string; recommendation: string; evidence: Record<string, unknown>; status: string; note: string | null; updatedAt: string }
interface Turn { role: 'user' | 'assistant'; content: string; tools?: string[] }

const SUGGESTED = [
  'Which medicines are likely to run out this week?',
  'Which products expire in the next 60 days and what is the stock value?',
  'Compare this month’s sales and gross profit with last month.',
  'Prepare a purchase plan within ₹25,000.',
  'Which suppliers do I still owe money to?',
  'Who gave the most discount in the last 30 days?',
];
const SEV: Record<string, 'destructive' | 'warning' | 'secondary'> = { HIGH: 'destructive', MEDIUM: 'warning', LOW: 'secondary' };
const TOOL_LABEL: Record<string, string> = {
  profit_and_loss: 'Profit & Loss', profitability: 'Profitability', expiry_risk: 'Expiry Centre', purchase_plan: 'Purchase Plan',
  find_medicine: 'Medicines', supplier_payables: 'Supplier balances', customer_dues: 'Customer dues', daily_sales: 'Daily sales',
  discounts: 'Discounts', open_insights: 'Insights',
};

/** Ask PharmaSmart (answers from your own records) + rule-based insights */
export function InsightsPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'ask' | 'insights'>('ask');
  const [status, setStatus] = useState('OPEN');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const { data: aiStatus } = useQuery({ queryKey: ['assistant-status'], queryFn: () => assistantApi.status().then((r) => r.data.data as { configured: boolean }) });
  const { data: insightData, isLoading } = useQuery({ queryKey: ['insights', status], queryFn: () => insightApi.getAll(status).then((r) => r.data as { data: Insight[]; meta: { counts: Record<string, number> } }) });

  const ask = useMutation({
    mutationFn: (q: string) => assistantApi.ask(q, turns.map(({ role, content }) => ({ role, content }))),
    onMutate: (q) => { setTurns((t) => [...t, { role: 'user', content: q }]); setQuestion(''); },
    onSuccess: (r) => setTurns((t) => [...t, { role: 'assistant', content: r.data.data.answer, tools: r.data.data.toolsUsed }]),
    onError: (e) => { setTurns((t) => t.slice(0, -1)); toastError(e); },
  });
  const refresh = useMutation({
    mutationFn: () => insightApi.refresh(),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['insights'] }); const d = r.data.data; toast({ title: `Checked: ${d.findings} findings (${d.created} new, ${d.autoResolved} cleared)`, variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const setInsight = useMutation({
    mutationFn: ({ id, s }: { id: string; s: string }) => insightApi.update(id, s),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['insights'] }),
    onError: (e) => toastError(e),
  });

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [turns, ask.isPending]);
  const send = (q: string) => { if (q.trim().length >= 3 && !ask.isPending) ask.mutate(q.trim()); };
  const counts = insightData?.meta.counts ?? {};
  const list = insightData?.data ?? [];

  return (
    <div className="space-y-6 page-enter">
      <PageHeader icon={Sparkles} title="Ask PharmaSmart" subtitle="Questions about your own sales, stock, expiry, suppliers and profit — answered from your records" />
      <PillTabs value={tab} onChange={setTab} options={[{ value: 'ask', label: 'Ask a question' }, { value: 'insights', label: 'Insights', count: counts.OPEN ?? 0 }]} />

      {tab === 'ask' && (
        <Panel className="flex flex-col min-h-[60vh]">
          {aiStatus && !aiStatus.configured && (
            <div className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              The assistant is not switched on for this server yet (it needs an Anthropic API key). Insights below work without it.
            </div>
          )}
          <div className="flex-1 overflow-y-auto p-4 space-y-4" aria-live="polite">
            {turns.length === 0 && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">Try one of these:</p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTED.map((q) => (
                    <button key={q} onClick={() => send(q)} disabled={!aiStatus?.configured} className="text-left text-sm rounded-xl border border-border bg-card px-3 py-2 hover:border-primary/40 hover:bg-primary/5 disabled:opacity-50">{q}</button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">The assistant only reads your reports. It cannot place orders, change stock or send messages, and it marks forecasts and estimates as such.</p>
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className={t.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${t.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
                  {t.content}
                  {t.tools && t.tools.length > 0 && <p className="mt-2 text-[11px] opacity-70">Source: {t.tools.map((x) => TOOL_LABEL[x] ?? x).join(', ')}</p>}
                </div>
              </div>
            ))}
            {ask.isPending && <div className="text-sm text-muted-foreground animate-pulse">Checking your records…</div>}
            <div ref={endRef} />
          </div>
          <form className="border-t border-border p-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(question); }}>
            <label htmlFor="ask-q" className="sr-only">Your question</label>
            <input id="ask-q" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={1000} disabled={!aiStatus?.configured}
              placeholder="e.g. Why did profit drop compared with last week?" className="flex-1 h-10 rounded-xl border border-input bg-background px-3 text-sm" />
            <Button type="submit" loading={ask.isPending} disabled={question.trim().length < 3 || !aiStatus?.configured} className="gap-1"><Send className="h-4 w-4" /> Ask</Button>
          </form>
        </Panel>
      )}

      {tab === 'insights' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <PillTabs value={status} onChange={setStatus} options={[
              { value: 'OPEN', label: 'Open', count: counts.OPEN ?? 0 }, { value: 'REVIEWED', label: 'Reviewed', count: counts.REVIEWED ?? 0 },
              { value: 'RESOLVED', label: 'Resolved', count: counts.RESOLVED ?? 0 }, { value: 'DISMISSED', label: 'Dismissed', count: counts.DISMISSED ?? 0 },
            ]} />
            <Button variant="outline" size="sm" className="ml-auto gap-1" loading={refresh.isPending} onClick={() => refresh.mutate()}><RefreshCw className="h-3.5 w-3.5" /> Check now</Button>
          </div>
          <p className="text-xs text-muted-foreground -mt-3">Insights are simple, checkable rules on your data (they run every night). Each shows the numbers behind it.</p>
          {isLoading ? <Empty>Loading…</Empty> : list.length === 0 ? <Panel><Empty>Nothing here. 👍</Empty></Panel> : (
            <div className="grid gap-3">
              {list.map((x) => (
                <Panel key={x.id}>
                  <div className="p-4 space-y-2">
                    <div className="flex flex-wrap items-start gap-2">
                      <Badge variant={SEV[x.severity]}>{x.severity.toLowerCase()}</Badge>
                      <p className="font-semibold flex-1 min-w-0">{x.title}</p>
                      <span className="text-xs text-muted-foreground">{formatDateTime(x.updatedAt)}</span>
                    </div>
                    <p className="text-sm flex gap-1.5"><Lightbulb className="h-4 w-4 text-amber-500 flex-shrink-0 mt-0.5" />{x.recommendation}</p>
                    <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Evidence</summary><pre className="mt-1 whitespace-pre-wrap break-words bg-muted/50 rounded-lg p-2">{JSON.stringify(x.evidence, null, 2)}</pre></details>
                    {x.note && <p className="text-xs text-muted-foreground">Note: {x.note}</p>}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {x.status === 'OPEN' && <Button size="sm" variant="outline" className="gap-1" onClick={() => setInsight.mutate({ id: x.id, s: 'REVIEWED' })}><Eye className="h-3.5 w-3.5" /> Mark reviewed</Button>}
                      {x.status !== 'RESOLVED' && <Button size="sm" variant="outline" className="gap-1" onClick={() => setInsight.mutate({ id: x.id, s: 'RESOLVED' })}><CheckCircle2 className="h-3.5 w-3.5" /> Resolved</Button>}
                      {x.status !== 'DISMISSED' && <Button size="sm" variant="ghost" className="gap-1" onClick={() => setInsight.mutate({ id: x.id, s: 'DISMISSED' })}><EyeOff className="h-3.5 w-3.5" /> Dismiss</Button>}
                      {(x.status === 'DISMISSED' || x.status === 'RESOLVED') && <Button size="sm" variant="ghost" onClick={() => setInsight.mutate({ id: x.id, s: 'OPEN' })}>Reopen</Button>}
                    </div>
                  </div>
                </Panel>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
