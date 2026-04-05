import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { X, CheckCircle, AlertCircle, Info } from 'lucide-react';

export function Toaster() {
  const { toasts, dismiss } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 w-80">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            'flex items-start gap-3 p-4 rounded-xl shadow-lg border animate-fade-in',
            'bg-card text-card-foreground',
            t.variant === 'destructive' && 'border-destructive/50 bg-destructive/10',
            t.variant === 'success' && 'border-emerald-500/50 bg-emerald-50 dark:bg-emerald-900/20',
          )}
        >
          {t.variant === 'destructive' && <AlertCircle className="h-4 w-4 text-destructive flex-shrink-0 mt-0.5" />}
          {t.variant === 'success' && <CheckCircle className="h-4 w-4 text-emerald-500 flex-shrink-0 mt-0.5" />}
          {(!t.variant || t.variant === 'default') && <Info className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />}
          <div className="flex-1 min-w-0">
            {t.title && <p className="text-sm font-semibold">{t.title}</p>}
            {t.description && <p className="text-xs text-muted-foreground mt-0.5">{t.description}</p>}
          </div>
          <button onClick={() => dismiss(t.id)} className="text-muted-foreground hover:text-foreground flex-shrink-0">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
