import { Lock, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '@/store/auth.store';
import { useSubscription } from '@/hooks/useSubscription';
import { formatDate } from '@/lib/utils';

/**
 * Grace period: a reminder. After it: read-only — the pharmacy keeps viewing and
 * exporting all its data; new sales and stock changes wait for renewal.
 */
export function SubscriptionBanner() {
  const role = useAuthStore((s) => s.user?.role);
  const { data } = useSubscription();
  if (!data || data.level === 'full') return null;
  const readOnly = data.level === 'read-only';
  return (
    <div role="status" className={`flex items-center gap-2 px-4 py-2 text-sm ${readOnly ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-900'}`}>
      {readOnly ? <Lock className="h-4 w-4 flex-shrink-0" /> : <Clock className="h-4 w-4 flex-shrink-0" />}
      <span>
        {readOnly
          ? (data.status === 'SUSPENDED' ? 'This account is suspended.' : 'Your subscription has expired.') + ' You can still view and export all your data. Renew to record new sales and stock.'
          : `Your subscription ended on ${formatDate(data.endDate)}. You are in the grace period — renew soon to avoid read-only mode.`}
      </span>
      {role === 'BRANCH_ADMIN' && <Link to="/billing" className={`ml-auto font-semibold underline whitespace-nowrap ${readOnly ? 'text-white' : ''}`}>Renew</Link>}
    </div>
  );
}
