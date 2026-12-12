import { useQuery } from '@tanstack/react-query';
import { DollarSign, TrendingDown, TrendingUp, CreditCard } from 'lucide-react';
import { reportApi } from '@/api';
import { StatsCard } from '@/components/shared/StatsCard';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { DayBookCard } from './DayBookCard';
import { ExpensesCard } from './ExpensesCard';
import { ShiftsCard } from './ShiftsCard';

export function FinancePage() {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '₹';

  const { data: closingData } = useQuery({
    queryKey: ['closing-report'],
    queryFn: () => reportApi.getClosing().then((r) => r.data.data),
  });

  const salesSummary = closingData?.salesSummary;
  const purchaseSummary = closingData?.purchaseSummary;
  const todaySales = Number(salesSummary?._sum?.totalAmount || 0);
  const todayCollected = Number(salesSummary?._sum?.paidAmount || 0);
  const todayDue = Number(salesSummary?._sum?.dueAmount || 0);
  const todayPurchase = Number(purchaseSummary?._sum?.grandTotal || 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold">Finance & Accounts</h1>
        <p className="text-sm text-muted-foreground">Today: {formatDate(new Date())}</p>
      </div>

      <div className="mobile-tiles grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard title="Today's Sales" value={formatCurrency(todaySales, symbol)} subtitle={`${salesSummary?._count || 0} invoices`} icon={TrendingUp} iconColor="text-blue-600" iconBg="bg-blue-100 dark:bg-blue-900/30" />
        <StatsCard title="Paid on today's bills" value={formatCurrency(todayCollected, symbol)} icon={DollarSign} iconColor="text-emerald-600" iconBg="bg-emerald-100 dark:bg-emerald-900/30" />
        <StatsCard title="Still due on today's bills" value={formatCurrency(todayDue, symbol)} icon={CreditCard} iconColor="text-amber-600" iconBg="bg-amber-100 dark:bg-amber-900/30" />
        <StatsCard title="Today's Purchases" value={formatCurrency(todayPurchase, symbol)} subtitle={`${purchaseSummary?._count || 0} bills · counted when paid`} icon={TrendingDown} iconColor="text-orange-600" iconBg="bg-orange-100 dark:bg-orange-900/30" />
      </div>

      <DayBookCard />
      <ShiftsCard />
      <ExpensesCard />
    </div>
  );
}
