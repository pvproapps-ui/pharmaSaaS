import { cn } from '@/lib/utils';
import { LucideIcon } from 'lucide-react';

interface StatsCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  iconColor?: string;
  iconBg?: string;
  trend?: { value: number; label: string };
  onClick?: () => void;
}

export function StatsCard({ title, value, subtitle, icon: Icon, iconColor = 'text-primary', iconBg = 'bg-primary/10', trend, onClick }: StatsCardProps) {
  return (
    <div
      className={cn(
        'bg-card border border-border rounded-2xl p-5 flex items-start gap-4 transition-all duration-200',
        onClick && 'cursor-pointer hover:shadow-md hover:border-primary/30 hover:-translate-y-0.5',
      )}
      onClick={onClick}
    >
      <div className={cn('w-11 h-11 rounded-2xl flex items-center justify-center flex-shrink-0', iconBg)}>
        <Icon className={cn('h-5 w-5', iconColor)} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">{title}</p>
        <p className="text-2xl font-extrabold text-foreground mt-1 truncate">{value}</p>
        {subtitle && <p className="text-xs text-muted-foreground mt-0.5 truncate">{subtitle}</p>}
        {trend && (
          <p className={cn('text-xs mt-1.5 font-semibold flex items-center gap-1', trend.value >= 0 ? 'text-emerald-600' : 'text-destructive')}>
            <span>{trend.value >= 0 ? '▲' : '▼'}</span>
            {Math.abs(trend.value)}% {trend.label}
          </p>
        )}
      </div>
    </div>
  );
}
