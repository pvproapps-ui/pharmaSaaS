import { BranchSubscription } from '@/types';
import { cn } from '@/lib/utils';

function daysUntil(dateStr: string) {
  return Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86400000);
}

export function SubscriptionBadge({ sub }: { sub?: BranchSubscription | null }) {
  if (!sub) {
    return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground">No Plan</span>;
  }

  const days = daysUntil(sub.endDate);
  const planName = sub.plan?.name ?? 'Plan';

  const configs = {
    ACTIVE:    { bg: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400', dot: 'bg-emerald-500', label: days <= 30 ? `${planName} · ${days}d left` : planName },
    GRACE:     { bg: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',   dot: 'bg-amber-500',   label: `Grace · ${Math.max(0, days + (sub.gracePeriodDays ?? 7))}d` },
    EXPIRED:   { bg: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',           dot: 'bg-red-500',     label: 'Expired' },
    SUSPENDED: { bg: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',      dot: 'bg-slate-400',   label: 'Suspended' },
  };

  const cfg = configs[sub.status] ?? configs.EXPIRED;

  return (
    <span className={cn('inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold', cfg.bg)}>
      <span className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0', cfg.dot)} />
      {cfg.label}
    </span>
  );
}
