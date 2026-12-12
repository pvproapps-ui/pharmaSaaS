import { NavLink, useLocation } from 'react-router-dom';
import { LayoutDashboard, ShoppingCart, ClipboardList, Pill, Menu, Building2, Package, Users } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';

interface Tab { to: string; label: string; icon: React.ElementType; primary?: boolean }

/**
 * Phone/tablet tab bar. The most-used screens are one tap away; "More" opens
 * the full side menu. Hidden on desktop, where the sidebar is always visible.
 */
export function BottomNav({ onMore }: { onMore: () => void }) {
  const role = useAuthStore((s) => s.user?.role);
  const { pathname } = useLocation();
  const { t } = useTranslation();

  const tabs: Tab[] = role === 'MASTER_ADMIN'
    ? [
        { to: '/master-dashboard', label: t('nav.home'), icon: LayoutDashboard },
        { to: '/branches', label: t('nav.branches'), icon: Building2 },
        { to: '/billing/plans', label: t('nav.plans'), icon: Package },
      ]
    : [
        { to: '/dashboard', label: t('nav.home'), icon: LayoutDashboard },
        { to: '/sales', label: t('nav.sales'), icon: ClipboardList },
        { to: '/sales/new', label: t('nav.sell'), icon: ShoppingCart, primary: true },
        { to: '/inventory', label: t('nav.stock'), icon: Pill },
        { to: '/customers', label: t('nav.customers'), icon: Users },
      ];

  // Exact match for /sales so it doesn't light up on /sales/new
  const isActive = (to: string) => pathname === to || (to !== '/sales' && pathname.startsWith(`${to}/`));

  return (
    <nav
      aria-label="Main"
      className="lg:hidden flex-shrink-0 border-t border-border bg-card/95 backdrop-blur"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <ul className="flex items-stretch justify-around h-16">
        {tabs.map(({ to, label, icon: Icon, primary }) => {
          const active = isActive(to);
          return (
            <li key={to} className="flex-1">
              <NavLink
                to={to}
                className={cn(
                  'h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors',
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {primary ? (
                  <span className="-mt-5 w-12 h-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-lg ring-4 ring-background">
                    <Icon className="h-5 w-5" />
                  </span>
                ) : (
                  <Icon className={cn('h-5 w-5', active && 'stroke-[2.5]')} />
                )}
                <span>{label}</span>
              </NavLink>
            </li>
          );
        })}
        <li className="flex-1">
          <button
            type="button"
            onClick={onMore}
            className="w-full h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          >
            <Menu className="h-5 w-5" />
            <span>{t('nav.more')}</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
