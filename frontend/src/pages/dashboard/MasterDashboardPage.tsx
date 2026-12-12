import { useQuery } from '@tanstack/react-query';
import { Building2, Users, ShoppingCart, TrendingUp, CheckCircle, XCircle, Plus, ArrowRight, CalendarClock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { dashboardApi, subscriptionApi } from '@/api';
import { StatsCard } from '@/components/shared/StatsCard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatDate } from '@/lib/utils';

export function MasterDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['master-dashboard'],
    queryFn: () => dashboardApi.getMaster().then((r) => r.data.data),
    refetchInterval: 60_000,
  });

  const { data: expiring = [] } = useQuery({
    queryKey: ['subscriptions-expiring'],
    queryFn: () => subscriptionApi.getExpiring().then((r) => r.data.data),
  });

  if (isLoading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-24 rounded-xl bg-muted" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Master Dashboard</h1>
          <p className="text-sm text-muted-foreground">Platform-wide overview</p>
        </div>
        <Link to="/branches">
          <Button size="sm"><Plus className="h-3.5 w-3.5" />New Branch</Button>
        </Link>
      </div>

      {/* KPIs */}
      <div className="mobile-tiles grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard title="Total Branches" value={data?.totalBranches || 0} subtitle={`${data?.activeBranches || 0} active`} icon={Building2} iconColor="text-blue-600" iconBg="bg-blue-100 dark:bg-blue-900/30" />
        <StatsCard title="Active Branches" value={data?.activeBranches || 0} icon={CheckCircle} iconColor="text-emerald-600" iconBg="bg-emerald-100 dark:bg-emerald-900/30" />
        <StatsCard title="Total Users" value={data?.totalUsers || 0} icon={Users} iconColor="text-violet-600" iconBg="bg-violet-100 dark:bg-violet-900/30" />
        <StatsCard title="Platform Sales" value={formatCurrency(data?.totalSalesAmount || 0)} subtitle={`${data?.totalSalesCount || 0} total`} icon={ShoppingCart} iconColor="text-orange-600" iconBg="bg-orange-100 dark:bg-orange-900/30" />
      </div>

      {expiring.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-700">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2"><CalendarClock className="h-4 w-4 text-amber-600" />Subscriptions ending within 30 days</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {expiring.map((sub: { id: string; endDate: string; status: string; branch: { id: string; name: string; code: string }; plan: { name: string } }) => {
                const days = Math.ceil((new Date(sub.endDate).getTime() - Date.now()) / 86400000);
                return (
                  <li key={sub.id} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{sub.branch.name} <span className="text-xs text-muted-foreground">({sub.branch.code})</span></p>
                      <p className="text-xs text-muted-foreground">{sub.plan.name} · ends {formatDate(sub.endDate)}</p>
                    </div>
                    <Badge variant={days < 0 ? 'destructive' : days <= 7 ? 'warning' : 'secondary'}>
                      {days < 0 ? `In grace (${-days}d over)` : days === 0 ? 'Ends today' : `${days} days left`}
                    </Badge>
                    <Link to="/branches" className="text-xs text-primary hover:underline whitespace-nowrap">Renew</Link>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Branch Summary */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-primary" />
              Branch Overview
            </span>
            <Link to="/branches" className="text-xs text-primary flex items-center gap-1 font-normal">
              Manage branches <ArrowRight className="h-3 w-3" />
            </Link>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="text-left px-5 py-2.5 font-medium text-muted-foreground text-xs">Branch</th>
                  <th className="text-center px-5 py-2.5 font-medium text-muted-foreground text-xs">Status</th>
                  <th className="text-right px-5 py-2.5 font-medium text-muted-foreground text-xs">Users</th>
                  <th className="text-right px-5 py-2.5 font-medium text-muted-foreground text-xs">Medicines</th>
                  <th className="text-right px-5 py-2.5 font-medium text-muted-foreground text-xs">Sales</th>
                  <th className="text-right px-5 py-2.5 font-medium text-muted-foreground text-xs">Customers</th>
                  <th className="text-right px-5 py-2.5 font-medium text-muted-foreground text-xs">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data?.branchSummaries?.map((branch: {
                  id: string; name: string; code: string; isActive: boolean;
                  createdAt: string;
                  _count: { users: number; medicines: number; sales: number; customers: number };
                }) => (
                  <tr key={branch.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-5 py-3">
                      <p className="font-medium">{branch.name}</p>
                      <p className="text-xs text-muted-foreground font-mono">{branch.code}</p>
                    </td>
                    <td className="px-5 py-3 text-center">
                      <Badge variant={branch.isActive ? 'success' : 'destructive'}>
                        {branch.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-right">{branch._count.users}</td>
                    <td className="px-5 py-3 text-right">{branch._count.medicines}</td>
                    <td className="px-5 py-3 text-right">{branch._count.sales}</td>
                    <td className="px-5 py-3 text-right">{branch._count.customers}</td>
                    <td className="px-5 py-3 text-right text-xs text-muted-foreground">{formatDate(branch.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
