import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';

/** Readable message from an axios error */
export const apiError = (err: unknown, fallback = 'Something went wrong') =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export const toastError = (err: unknown, fallback?: string) => toast({ title: apiError(err, fallback), variant: 'destructive' });

export function PageHeader({ icon: Icon, title, subtitle, actions }: { icon: LucideIcon; title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2">
          <Icon className="h-5 w-5 sm:h-6 sm:w-6 text-primary" /> {title}
        </h1>
        {subtitle && <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2 flex-wrap self-start sm:self-auto">{actions}</div>}
    </div>
  );
}

export function Panel({ title, subtitle, actions, children, className }: { title?: string; subtitle?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('bg-card border border-border rounded-2xl shadow-sm overflow-hidden', className)}>
      {(title || actions) && (
        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            {title && <h2 className="font-semibold">{title}</h2>}
            {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function PillTabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[] }) {
  return (
    <div className="flex gap-2 flex-wrap" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'px-4 py-1.5 rounded-full text-sm font-medium transition-colors border',
            value === o.value ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-border hover:bg-muted',
          )}
        >
          {o.label}{o.count != null && <span className="ml-1.5 opacity-75">({o.count})</span>}
        </button>
      ))}
    </div>
  );
}

export const Th = ({ children, right, center }: { children?: React.ReactNode; right?: boolean; center?: boolean }) => (
  <th className={cn('px-4 py-3 font-medium text-muted-foreground whitespace-nowrap', right ? 'text-right' : center ? 'text-center' : 'text-left')}>{children}</th>
);
export const Td = ({ children, right, center, className }: { children?: React.ReactNode; right?: boolean; center?: boolean; className?: string }) => (
  <td className={cn('px-4 py-3', right && 'text-right tabular-nums', center && 'text-center', className)}>{children}</td>
);

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="p-8 text-center text-sm text-muted-foreground">{children}</div>;
}

/** Small "this is an estimate / forecast" marker so forecasts are never mistaken for recorded figures */
export function EstimateTag({ title = 'Estimate' }: { title?: string }) {
  return <span className="ml-1 rounded border border-dashed border-amber-400 px-1 text-[10px] font-semibold uppercase tracking-wide text-amber-600">{title}</span>;
}

export const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
