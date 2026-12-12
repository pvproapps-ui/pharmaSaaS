import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, Rocket, ChevronRight } from 'lucide-react';
import api from '@/api/client';
import { useAuthStore } from '@/store/auth.store';
import { Button } from '@/components/ui/button';

const STEP_TEXT: Record<string, { title: string; desc: string }> = {
  shop: { title: 'Shop details', desc: 'Address and phone for bills and receipts' },
  licence: { title: 'Drug licence & GST', desc: 'Printed on every bill; GST on or off' },
  medicines: { title: 'Add your medicines', desc: 'Import from Excel or add one by one' },
  staff: { title: 'Add staff logins', desc: 'Give each counter person their own login' },
  firstSale: { title: 'Make your first sale', desc: 'Try the POS — scan a barcode or search' },
};

interface Onboarding { completedAt: string | null; steps: { key: string; done: boolean; link: string; optional?: boolean }[] }

/** First-run checklist for a new pharmacy, shown on the dashboard until dismissed */
export function OnboardingChecklist() {
  const qc = useQueryClient();
  const isAdmin = useAuthStore((s) => s.user?.role === 'BRANCH_ADMIN');
  const { data } = useQuery<Onboarding>({
    queryKey: ['onboarding'],
    queryFn: () => api.get('/settings/onboarding').then((r) => r.data.data),
    enabled: isAdmin,
  });
  const dismiss = useMutation({
    mutationFn: () => api.post('/settings/onboarding/complete'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['onboarding'] }),
  });

  if (!isAdmin || !data || data.completedAt) return null;
  const done = data.steps.filter((s) => s.done).length;
  const required = data.steps.filter((s) => !s.optional);
  const ready = required.every((s) => s.done);
  const pct = Math.round((done / data.steps.length) * 100);

  return (
    <section className="rounded-2xl border border-primary/30 bg-card overflow-hidden" aria-label="Setup checklist">
      <div className="px-5 py-4 flex items-center gap-3" style={{ background: 'linear-gradient(135deg, hsl(239 84% 67% / 0.12), hsl(271 81% 66% / 0.10))' }}>
        <div className="w-10 h-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center flex-shrink-0"><Rocket className="h-5 w-5" /></div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{ready ? 'Your pharmacy is ready!' : 'Get your pharmacy ready'}</p>
          <p className="text-xs text-muted-foreground">{done} of {data.steps.length} done — takes about 10 minutes</p>
          <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden"><div className="h-full bg-primary rounded-full transition-all" style={{ width: `${pct}%` }} /></div>
        </div>
        <Button size="sm" variant={ready ? 'default' : 'outline'} loading={dismiss.isPending} onClick={() => dismiss.mutate()}>
          {ready ? 'Done' : 'Hide'}
        </Button>
      </div>
      <ul className="divide-y divide-border">
        {data.steps.map((s) => (
          <li key={s.key}>
            <Link to={s.link} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/40 transition-colors">
              {s.done ? <CheckCircle2 className="h-5 w-5 text-emerald-500 flex-shrink-0" /> : <Circle className="h-5 w-5 text-muted-foreground flex-shrink-0" />}
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-medium ${s.done ? 'text-muted-foreground line-through' : ''}`}>
                  {STEP_TEXT[s.key]?.title ?? s.key}{s.optional && <span className="text-[10px] font-normal text-muted-foreground no-underline"> · optional</span>}
                </p>
                <p className="text-xs text-muted-foreground">{STEP_TEXT[s.key]?.desc}</p>
              </div>
              {!s.done && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
