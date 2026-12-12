import { Menu, Bell, Sun, Moon, Search, ChevronDown, X, CheckCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher';
import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth.store';
import { getInitials } from '@/lib/utils';
import { cn } from '@/lib/utils';
import { Link } from 'react-router-dom';
import { notificationApi } from '@/api';
import { NotificationLog } from '@/types';
import { ShiftBar } from '@/components/pos/ShiftBar';

interface HeaderProps {
  onMenuClick: () => void;
}

const NOTIF_ICONS: Record<string, string> = {
  LOW_STOCK: '📦',
  EXPIRY_ALERT: '⚠️',
  SUBSCRIPTION_EXPIRY: '💳',
  PAYMENT_DUE: '💰',
};

export function Header({ onMenuClick }: HeaderProps) {
  const { t } = useTranslation();
  const { user, logout } = useAuthStore();
  const qc = useQueryClient();
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  // Close user menu on outside click
  useEffect(() => {
    if (!userMenuOpen) return;
    const handler = () => setUserMenuOpen(false);
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, [userMenuOpen]);

  // Close notif panel on outside click
  useEffect(() => {
    if (!notifOpen) return;
    const handler = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [notifOpen]);

  const { data: notifData } = useQuery({
    queryKey: ['notifications', { unreadOnly: false }],
    queryFn: () => notificationApi.getAll({ limit: 15 }).then((r) => r.data),
    refetchInterval: 60_000, // poll every 60s
  });

  const notifications: NotificationLog[] = notifData?.data ?? [];
  const unreadCount: number = notifData?.meta?.unreadCount ?? 0;

  const markReadMutation = useMutation({
    mutationFn: (id: string) => id === 'all' ? notificationApi.markAllRead() : notificationApi.markRead(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  return (
    <header className="sticky top-0 z-30 h-14 glass border-b border-border flex items-center px-4 gap-3 flex-shrink-0">
      {/* Mobile menu */}
      <button
        onClick={onMenuClick}
        className="lg:hidden p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
      >
        <Menu className="h-5 w-5" />
      </button>

      {/* Search bar */}
      <div className="flex-1 max-w-sm relative hidden sm:block">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
        <input
          type="text"
          placeholder={t('header.search')}
          className="w-full h-9 pl-9 pr-4 text-sm rounded-lg bg-muted/60 border border-border/50 placeholder:text-muted-foreground focus:bg-background transition-colors"
        />
        <kbd className="absolute right-3 top-1/2 -translate-y-1/2 hidden lg:inline-flex h-5 select-none items-center gap-1 rounded border border-border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground opacity-60">
          /
        </kbd>
      </div>

      <div className="flex items-center gap-1.5 ml-auto">
        {/* Branch pill */}
        {user?.branch && (
          <div className={cn(
            'hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border',
            user.branch.isActive
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-400 dark:border-emerald-800'
              : 'bg-red-50 text-red-600 border-red-200 dark:bg-red-900/20',
          )}>
            <span className={cn('w-1.5 h-1.5 rounded-full animate-pulse', user.branch.isActive ? 'bg-emerald-500' : 'bg-red-500')} />
            {user.branch.name}
          </div>
        )}

        {/* Start / end shift and cash handovers (branch staff) */}
        {user?.branch && ['BRANCH_ADMIN', 'MANAGER', 'SALESMAN'].includes(user.role) && <ShiftBar symbol="₹" />}

        {/* Quick sale button */}
        <Link
          to="/sales/new"
          className="hidden md:flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          + {t('header.newSale')}
        </Link>

        {/* Notifications */}
        <div className="relative" ref={notifRef}>
          <button
            onClick={() => setNotifOpen((v) => !v)}
            className="relative p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
          >
            <Bell style={{ width: '1.0625rem', height: '1.0625rem' }} />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[1rem] h-4 flex items-center justify-center rounded-full bg-red-500 text-white text-[9px] font-bold px-0.5 ring-2 ring-background">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 top-full mt-2 w-80 bg-card border border-border rounded-2xl shadow-2xl z-50 overflow-hidden">
              {/* Header */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                <p className="text-sm font-semibold">{t('header.notifications')}</p>
                <div className="flex items-center gap-2">
                  {unreadCount > 0 && (
                    <button
                      onClick={() => markReadMutation.mutate('all')}
                      className="flex items-center gap-1 text-xs text-primary hover:underline"
                    >
                      <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                    </button>
                  )}
                  <button onClick={() => setNotifOpen(false)} className="p-0.5 hover:text-destructive">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* List */}
              <div className="max-h-80 overflow-y-auto divide-y divide-border">
                {notifications.length === 0 ? (
                  <div className="py-8 text-center text-sm text-muted-foreground">{t('header.noNotifications')}</div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => !n.isRead && markReadMutation.mutate(n.id)}
                      className={cn(
                        'flex gap-3 px-4 py-3 cursor-pointer transition-colors hover:bg-muted/50',
                        !n.isRead && 'bg-primary/5',
                      )}
                    >
                      <span className="text-base flex-shrink-0 mt-0.5">{NOTIF_ICONS[n.type] || '🔔'}</span>
                      <div className="flex-1 min-w-0">
                        <p className={cn('text-xs font-medium leading-snug', !n.isRead && 'text-foreground font-semibold')}>
                          {n.title}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{n.message}</p>
                        <p className="text-[10px] text-muted-foreground/60 mt-1">
                          {new Date(n.sentAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                        </p>
                      </div>
                      {!n.isRead && <span className="w-2 h-2 rounded-full bg-primary flex-shrink-0 mt-1.5" />}
                    </div>
                  ))
                )}
              </div>

              {notifications.length > 0 && (
                <div className="px-4 py-2.5 border-t border-border text-center">
                  <Link to="/audit-logs" onClick={() => setNotifOpen(false)} className="text-xs text-primary hover:underline">
                    View audit log →
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>

        <LanguageSwitcher compact className="hidden sm:inline-flex px-1.5 py-1 rounded-lg hover:bg-muted text-muted-foreground" />

        {/* Dark mode toggle */}
        <button
          onClick={() => setDark(!dark)}
          className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        {/* User menu */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => setUserMenuOpen(!userMenuOpen)}
            className="flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-xl hover:bg-muted transition-colors"
          >
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-[10px] font-bold text-white flex-shrink-0">
              {getInitials(user?.name || 'U')}
            </div>
            <div className="hidden md:block text-left">
              <p className="text-xs font-semibold leading-tight text-foreground">{user?.name}</p>
              <p className="text-[10px] text-muted-foreground capitalize leading-tight">
                {user?.role?.replace(/_/g, ' ').toLowerCase()}
              </p>
            </div>
            <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground hidden md:block transition-transform', userMenuOpen && 'rotate-180')} />
          </button>

          {userMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-48 bg-card border border-border rounded-xl shadow-lg py-1 z-50">
              <div className="px-3 py-2 border-b border-border">
                <p className="text-sm font-semibold text-foreground">{user?.name}</p>
                <p className="text-xs text-muted-foreground">{user?.email}</p>
              </div>
              <button
                onClick={logout}
                className="w-full text-left px-3 py-2 text-sm text-destructive hover:bg-destructive/10 transition-colors flex items-center gap-2"
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
