import { useQuery } from '@tanstack/react-query';
import { authApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';

export interface SubscriptionInfo { level: 'full' | 'grace' | 'read-only'; endDate: string | null; status: string | null; features: 'all' | string[] }

/** The branch's subscription access and plan features (from /auth/me) */
export function useSubscription() {
  const role = useAuthStore((s) => s.user?.role);
  const q = useQuery({
    queryKey: ['me-subscription'],
    enabled: !!role && role !== 'MASTER_ADMIN',
    staleTime: 5 * 60_000,
    queryFn: () => authApi.getMe().then((r) => (r.data.data?.subscription ?? null) as SubscriptionInfo | null),
  });
  const has = (feature?: string) => !feature || role === 'MASTER_ADMIN' || !q.data || q.data.features === 'all' || q.data.features.includes(feature);
  return { ...q, has };
}
