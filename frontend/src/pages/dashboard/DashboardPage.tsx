import { useQuery } from '@tanstack/react-query';
import {
  ShoppingCart, DollarSign, TrendingUp, Package, PackageOpen,
  AlertTriangle, Users, Truck, Calendar, ArrowRight, Zap,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, BarChart, Bar, Cell,
} from 'recharts';
import { dashboardApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatDate, isExpiringSoon } from '@/lib/utils';
import { OnboardingChecklist } from '@/components/shared/OnboardingChecklist';
import { useTranslation } from 'react-i18next';

const BAR_COLORS = ['#6366f1', '#8b5cf6', '#a78bfa', '#c4b5fd', '#ddd6fe'];

function KpiCard({
  title, value, stat1Label, stat1Value, stat2Label, stat2Value, icon: Icon, gradient,
}: {
  title: string;
  value: string | number;
  stat1Label?: string;
  stat1Value?: string | number;
  stat2Label?: string;
  stat2Value?: string | number;
  icon: React.ElementType;
  gradient: string;
}) {
  return (
    <div
      className="relative rounded-xl px-4 py-3 overflow-hidden group hover:scale-[1.02] transition-transform duration-200 cursor-default"
      style={{ background: gradient }}
    >
      {/* Decorative circle */}
      <div className="absolute -right-4 -top-4 w-20 h-20 rounded-full pointer-events-none" style={{ background: 'rgba(255,255,255,0.08)' }} />

      {/* Title + Icon row */}
      <div className="flex items-center justify-between gap-2 relative">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/80">{title}</p>
        <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(255,255,255,0.18)' }}>
          <Icon style={{ width: 14, height: 14, color: '#fff' }} />
        </div>
      </div>

      {/* Value */}
      <p className="text-xl font-extrabold text-white mt-1 mb-2 relative truncate leading-tight">{value}</p>

      {/* Sub-stats */}
      {(stat1Label || stat2Label) && (
        <div className="flex flex-col gap-px relative" style={{ borderTop: '1px solid rgba(255,255,255,0.18)', paddingTop: 6 }}>
          {stat1Label && (
            <div className="flex justify-between text-[11px] text-white/65">
              <span>{stat1Label}</span>
              <span className="font-semibold text-white">{stat1Value ?? '—'}</span>
            </div>
          )}
          {stat2Label && (
            <div className="flex justify-between text-[11px] text-white/65">
              <span>{stat2Label}</span>
              <span className="font-semibold text-white">{stat2Value ?? '—'}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function DashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => dashboardApi.get().then((r) => r.data.data),
    refetchInterval: 60_000,
  });

  if (isLoading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-8 bg-muted rounded-lg w-48" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-28 rounded-2xl bg-muted" />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 h-72 rounded-2xl bg-muted" />
          <div className="h-72 rounded-2xl bg-muted" />
        </div>
      </div>
    );
  }

  const k = data?.kpis;

  return (
    <div className="space-y-5 page-enter">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-foreground">{t('dash.title')}</h1>
          <p className="text-sm text-muted-foreground">{formatDate(new Date())} — {user?.branch?.name || 'Platform'}</p>
        </div>
        <Link to="/sales/new" className="flex-shrink-0">
          <Button size="sm" className="gap-1.5 shadow-sm whitespace-nowrap">
            <Zap className="h-3.5 w-3.5" />{t('dash.newSale')}
          </Button>
        </Link>
      </div>

      <OnboardingChecklist />

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard
          title={t('dash.todaysSales')}
          value={formatCurrency(k?.todaySalesAmount || 0, symbol)}
          stat1Label={t('dash.transactions')}
          stat1Value={k?.todaySalesCount || 0}
          stat2Label={t('dash.due')}
          stat2Value={formatCurrency(k?.todayDueAmount || 0, symbol)}
          icon={ShoppingCart}
          gradient="linear-gradient(135deg, #1565C0 0%, #42A5F5 100%)"
        />
        <KpiCard
          title={t('dash.cashCollected')}
          value={formatCurrency(k?.todayPaidAmount || 0, symbol)}
          stat1Label={t('dash.paidToday')}
          stat1Value={formatCurrency(k?.todayPaidAmount || 0, symbol)}
          stat2Label={t('dash.outstanding')}
          stat2Value={formatCurrency(k?.todayDueAmount || 0, symbol)}
          icon={DollarSign}
          gradient="linear-gradient(135deg, #2E7D32 0%, #66BB6A 100%)"
        />
        <KpiCard
          title={t('dash.monthSales')}
          value={formatCurrency(k?.monthSalesAmount || 0, symbol)}
          stat1Label={t('dash.invoices')}
          stat1Value={k?.monthSalesCount || 0}
          stat2Label={t('dash.purchases')}
          stat2Value={formatCurrency(k?.todayPurchaseAmount || 0, symbol)}
          icon={TrendingUp}
          gradient="linear-gradient(135deg, #4527A0 0%, #7C4DFF 100%)"
        />
        <KpiCard
          title={t('dash.medicines')}
          value={k?.totalMedicines || 0}
          stat1Label={t('dash.expired')}
          stat1Value={k?.expiredMedicines || 0}
          stat2Label={t('dash.lowStockAlerts')}
          stat2Value={data?.shortStockMedicines?.length || 0}
          icon={Package}
          gradient="linear-gradient(135deg, #00695C 0%, #26A69A 100%)"
        />
        <KpiCard
          title={t('dash.customers')}
          value={k?.totalCustomers || 0}
          stat1Label={t('dash.totalRegistered')}
          stat1Value={k?.totalCustomers || 0}
          icon={Users}
          gradient="linear-gradient(135deg, #AD1457 0%, #F06292 100%)"
        />
        <KpiCard
          title={t('dash.suppliers')}
          value={k?.totalSuppliers || 0}
          stat1Label={t('dash.totalRegistered')}
          stat1Value={k?.totalSuppliers || 0}
          icon={Truck}
          gradient="linear-gradient(135deg, #E65100 0%, #FFA726 100%)"
        />
        <KpiCard
          title={t('dash.todaysPurchases')}
          value={formatCurrency(k?.todayPurchaseAmount || 0, symbol)}
          stat1Label={t('dash.purchaseAmount')}
          stat1Value={formatCurrency(k?.todayPurchaseAmount || 0, symbol)}
          icon={PackageOpen}
          gradient="linear-gradient(135deg, #0277BD 0%, #29B6F6 100%)"
        />
        <KpiCard
          title={t('dash.stockAlerts')}
          value={(data?.shortStockMedicines?.length || 0) + (data?.expiringSoonMedicines?.length || 0)}
          stat1Label={t('dash.lowStock')}
          stat1Value={data?.shortStockMedicines?.length || 0}
          stat2Label={t('dash.expiringSoon')}
          stat2Value={data?.expiringSoonMedicines?.length || 0}
          icon={AlertTriangle}
          gradient="linear-gradient(135deg, #B71C1C 0%, #EF5350 100%)"
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Weekly Sales */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-primary" />
                Weekly Sales Trend
              </span>
              <Badge variant="secondary" className="font-normal text-xs">Last 7 days</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={230}>
              <AreaChart data={data?.weeklySales || []} margin={{ top: 5, right: 5, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="salesGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => new Date(v).toLocaleDateString('en', { weekday: 'short' })}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${symbol}${v}`}
                  width={50}
                />
                <Tooltip
                  formatter={(v: number) => [formatCurrency(v, symbol), 'Sales']}
                  labelFormatter={(l) => formatDate(l)}
                  contentStyle={{
                    background: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: 12,
                    boxShadow: '0 10px 25px rgba(0,0,0,0.1)',
                  }}
                  cursor={{ stroke: '#6366f1', strokeWidth: 1, strokeDasharray: '4 4' }}
                />
                <Area type="monotone" dataKey="total" stroke="#6366f1" strokeWidth={2.5} fill="url(#salesGradient)" dot={false} activeDot={{ r: 5, fill: '#6366f1' }} />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Top Selling */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <div className="w-2 h-2 rounded-full bg-violet-500" />
              Top Selling
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={data?.topSelling?.slice(0, 5) || []} layout="vertical" margin={{ top: 0, right: 10, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                <YAxis
                  dataKey="productName"
                  type="category"
                  tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                  axisLine={false}
                  tickLine={false}
                  width={72}
                  tickFormatter={(v: string) => v.length > 12 ? v.slice(0, 12) + '…' : v}
                />
                <Tooltip
                  contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 10 }}
                />
                <Bar dataKey="saleQty" radius={[0, 6, 6, 0]}>
                  {(data?.topSelling?.slice(0, 5) || []).map((_: unknown, i: number) => (
                    <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Alerts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Low Stock */}
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                </span>
                Low Stock Alert
              </span>
              <Link to="/inventory?status=low" className="text-xs text-primary flex items-center gap-1 font-normal hover:underline">
                View all <ArrowRight className="h-3 w-3" />
              </Link>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 mt-3">
            <div className="divide-y divide-border">
              {data?.shortStockMedicines?.slice(0, 6).map((m) => (
                <div key={m.id} className="flex items-center justify-between px-5 py-2.5 hover:bg-muted/40 transition-colors">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{m.productName}</p>
                    <p className="text-xs text-muted-foreground">Min stock: {m.shortStock}</p>
                  </div>
                  <Badge variant={m.instock === 0 ? 'destructive' : 'warning'} className="ml-3 flex-shrink-0">
                    {m.instock === 0 ? 'Out of stock' : `${m.instock} left`}
                  </Badge>
                </div>
              ))}
              {!data?.shortStockMedicines?.length && (
                <p className="text-sm text-muted-foreground text-center py-6">{t('dash.allHealthy')}</p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Expiring Soon */}
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
                  <Calendar className="h-3.5 w-3.5 text-red-500" />
                </span>
                Expiring Soon
              </span>
              <Link to="/inventory?status=expiring" className="text-xs text-primary flex items-center gap-1 font-normal hover:underline">
                View all <ArrowRight className="h-3 w-3" />
              </Link>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 mt-3">
            <div className="divide-y divide-border">
              {data?.expiringSoonMedicines?.slice(0, 6).map((m) => (
                <div key={m.id} className="flex items-center justify-between px-5 py-2.5 hover:bg-muted/40 transition-colors">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{m.productName}</p>
                    <p className="text-xs text-muted-foreground">In stock: {m.instock}</p>
                  </div>
                  <Badge variant={isExpiringSoon(m.expireDate, 7) ? 'destructive' : 'warning'} className="ml-3 flex-shrink-0">
                    {formatDate(m.expireDate)}
                  </Badge>
                </div>
              ))}
              {!data?.expiringSoonMedicines?.length && (
                <p className="text-sm text-muted-foreground text-center py-6">{t('dash.noExpiry')}</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Sales */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                <ShoppingCart className="h-3.5 w-3.5 text-blue-600" />
              </span>
              Recent Sales
            </span>
            <Link to="/sales">
              <Button variant="outline" size="sm" className="h-7 text-xs gap-1">
                View all <ArrowRight className="h-3 w-3" />
              </Button>
            </Link>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="text-left px-5 py-2.5 font-medium text-muted-foreground text-xs">{t('dash.invoice')}</th>
                  <th className="text-left px-5 py-2.5 font-medium text-muted-foreground text-xs hidden sm:table-cell">{t('dash.customer')}</th>
                  <th className="text-right px-5 py-2.5 font-medium text-muted-foreground text-xs">{t('dash.amount')}</th>
                  <th className="text-center px-5 py-2.5 font-medium text-muted-foreground text-xs hidden sm:table-cell">{t('dash.status')}</th>
                  <th className="text-right px-5 py-2.5 font-medium text-muted-foreground text-xs">{t('dash.date')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data?.recentSales?.slice(0, 8).map((s) => (
                  <tr key={s.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-primary">{s.invoiceNo}</td>
                    <td className="px-5 py-3 text-muted-foreground hidden sm:table-cell">{s.customer?.name || 'Walk-in'}</td>
                    <td className="px-5 py-3 text-right font-semibold">{formatCurrency(s.totalAmount, symbol)}</td>
                    <td className="px-5 py-3 text-center hidden sm:table-cell">
                      <Badge variant={s.payStatus === 'PAID' ? 'success' : s.payStatus === 'DUE' ? 'destructive' : 'warning'}>
                        {s.payStatus}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-muted-foreground">{formatDate(s.createdAt)}</td>
                  </tr>
                ))}
                {!data?.recentSales?.length && (
                  <tr>
                    <td colSpan={5} className="text-center py-8 text-muted-foreground text-sm">{t('dash.noSalesToday')}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
