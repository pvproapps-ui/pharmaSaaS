import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { DollarSign, TrendingDown, TrendingUp, Calculator, Plus } from 'lucide-react';
import { reportApi } from '@/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { StatsCard } from '@/components/shared/StatsCard';
import { toast } from '@/hooks/use-toast';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

export function FinancePage() {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';
  const qc = useQueryClient();
  const [closingOpen, setClosingOpen] = useState(false);
  const [closingForm, setClosingForm] = useState({
    openingBalance: '', cashIn: '', cashOut: '', adjustment: '',
  });

  const { data: closingData } = useQuery({
    queryKey: ['closing-report'],
    queryFn: () => reportApi.getClosing().then((r) => r.data.data),
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const cashIn = parseFloat(closingForm.cashIn) || 0;
      const cashOut = parseFloat(closingForm.cashOut) || 0;
      const opening = parseFloat(closingForm.openingBalance) || 0;
      const adjustment = parseFloat(closingForm.adjustment) || 0;
      const cashInHand = opening + cashIn - cashOut;
      const closingBalance = cashInHand + adjustment;
      return reportApi.saveClosing({
        openingBalance: opening,
        cashIn,
        cashOut,
        cashInHand,
        closingBalance,
        adjustment,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['closing-report'] });
      toast({ title: 'Closing saved', variant: 'success' });
      setClosingOpen(false);
      setClosingForm({ openingBalance: '', cashIn: '', cashOut: '', adjustment: '' });
    },
    onError: () => toast({ title: 'Failed to save closing', variant: 'destructive' }),
  });

  const salesSummary = closingData?.salesSummary;
  const purchaseSummary = closingData?.purchaseSummary;
  const lastClosing = closingData?.lastClosing;

  const todaySales = Number(salesSummary?._sum?.totalAmount || 0);
  const todayCollected = Number(salesSummary?._sum?.paidAmount || 0);
  const todayDue = Number(salesSummary?._sum?.dueAmount || 0);
  const todayPurchase = Number(purchaseSummary?._sum?.grandTotal || 0);
  const netCash = todayCollected - todayPurchase;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Finance & Accounts</h1>
          <p className="text-sm text-muted-foreground">Today: {formatDate(new Date())}</p>
        </div>
        <Button size="sm" onClick={() => setClosingOpen(true)}>
          <Calculator className="h-3.5 w-3.5" />Daily Closing
        </Button>
      </div>

      {/* Today's Financial Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Today's Sales"
          value={formatCurrency(todaySales, symbol)}
          subtitle={`${salesSummary?._count || 0} invoices`}
          icon={TrendingUp}
          iconColor="text-blue-600"
          iconBg="bg-blue-100 dark:bg-blue-900/30"
        />
        <StatsCard
          title="Cash Collected"
          value={formatCurrency(todayCollected, symbol)}
          subtitle={`Due: ${formatCurrency(todayDue, symbol)}`}
          icon={DollarSign}
          iconColor="text-emerald-600"
          iconBg="bg-emerald-100 dark:bg-emerald-900/30"
        />
        <StatsCard
          title="Today's Purchases"
          value={formatCurrency(todayPurchase, symbol)}
          icon={TrendingDown}
          iconColor="text-orange-600"
          iconBg="bg-orange-100 dark:bg-orange-900/30"
        />
        <StatsCard
          title="Net Cash Flow"
          value={formatCurrency(netCash, symbol)}
          icon={Calculator}
          iconColor={netCash >= 0 ? 'text-emerald-600' : 'text-destructive'}
          iconBg={netCash >= 0 ? 'bg-emerald-100 dark:bg-emerald-900/30' : 'bg-red-100 dark:bg-red-900/30'}
        />
      </div>

      {/* Last Closing */}
      {lastClosing && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Calculator className="h-4 w-4 text-primary" />
              Last Closing — {formatDate(lastClosing.date)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-sm">
              {[
                { label: 'Opening Balance', value: lastClosing.openingBalance, color: '' },
                { label: 'Cash In', value: lastClosing.cashIn, color: 'text-emerald-600' },
                { label: 'Cash Out', value: lastClosing.cashOut, color: 'text-destructive' },
                { label: 'Cash In Hand', value: lastClosing.cashInHand, color: 'text-blue-600' },
                { label: 'Adjustment', value: lastClosing.adjustment, color: 'text-amber-600' },
                { label: 'Closing Balance', value: lastClosing.closingBalance, color: 'text-violet-600 font-bold' },
              ].map((item) => (
                <div key={item.label} className="bg-muted rounded-lg p-3">
                  <p className="text-xs text-muted-foreground mb-1">{item.label}</p>
                  <p className={`text-sm font-semibold ${item.color}`}>{formatCurrency(Number(item.value), symbol)}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Today's Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-500" />
              Today's Sales Breakdown
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex justify-between items-center py-2 border-b border-border">
                <span className="text-sm text-muted-foreground">Total Sales Amount</span>
                <span className="font-semibold">{formatCurrency(todaySales, symbol)}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border">
                <span className="text-sm text-muted-foreground">Cash Collected</span>
                <span className="font-semibold text-emerald-600">{formatCurrency(todayCollected, symbol)}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border">
                <span className="text-sm text-muted-foreground">Due Amount</span>
                <span className="font-semibold text-destructive">{formatCurrency(todayDue, symbol)}</span>
              </div>
              <div className="flex justify-between items-center py-2">
                <span className="text-sm text-muted-foreground">Invoices Count</span>
                <span className="font-semibold">{salesSummary?._count || 0}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-orange-500" />
              Today's Purchase Breakdown
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex justify-between items-center py-2 border-b border-border">
                <span className="text-sm text-muted-foreground">Total Purchase Amount</span>
                <span className="font-semibold text-orange-600">{formatCurrency(todayPurchase, symbol)}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-border">
                <span className="text-sm text-muted-foreground">Purchase Count</span>
                <span className="font-semibold">{purchaseSummary?._count || 0}</span>
              </div>
              <div className="flex justify-between items-center py-2">
                <span className="text-sm text-muted-foreground">Net Position</span>
                <span className={`font-bold ${netCash >= 0 ? 'text-emerald-600' : 'text-destructive'}`}>
                  {netCash >= 0 ? '+' : ''}{formatCurrency(netCash, symbol)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Daily Closing Modal */}
      <Dialog open={closingOpen} onClose={() => setClosingOpen(false)} title="Daily Closing" description="Record end-of-day cash position" size="md">
        <div className="space-y-4">
          <div className="bg-muted rounded-lg p-3 text-sm space-y-1">
            <div className="flex justify-between"><span className="text-muted-foreground">Today's Collected</span><span className="font-medium">{formatCurrency(todayCollected, symbol)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Today's Purchases</span><span className="font-medium text-destructive">{formatCurrency(todayPurchase, symbol)}</span></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Opening Balance"
              type="number"
              step="0.01"
              value={closingForm.openingBalance}
              onChange={(e) => setClosingForm({ ...closingForm, openingBalance: e.target.value })}
              placeholder={lastClosing ? formatCurrency(Number(lastClosing.closingBalance), symbol) : '0.00'}
            />
            <Input
              label="Cash In"
              type="number"
              step="0.01"
              value={closingForm.cashIn}
              onChange={(e) => setClosingForm({ ...closingForm, cashIn: e.target.value })}
              placeholder={formatCurrency(todayCollected, symbol)}
            />
            <Input
              label="Cash Out"
              type="number"
              step="0.01"
              value={closingForm.cashOut}
              onChange={(e) => setClosingForm({ ...closingForm, cashOut: e.target.value })}
              placeholder="0.00"
            />
            <Input
              label="Adjustment"
              type="number"
              step="0.01"
              value={closingForm.adjustment}
              onChange={(e) => setClosingForm({ ...closingForm, adjustment: e.target.value })}
              placeholder="0.00"
            />
          </div>
          {(closingForm.openingBalance || closingForm.cashIn || closingForm.cashOut) && (
            <div className="bg-primary/5 rounded-lg p-3 text-sm font-medium flex justify-between">
              <span>Estimated Closing Balance</span>
              <span className="text-primary">
                {formatCurrency(
                  (parseFloat(closingForm.openingBalance) || 0) +
                  (parseFloat(closingForm.cashIn) || 0) -
                  (parseFloat(closingForm.cashOut) || 0) +
                  (parseFloat(closingForm.adjustment) || 0),
                  symbol
                )}
              </span>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setClosingOpen(false)}>Cancel</Button>
          <Button onClick={() => saveMutation.mutate()} loading={saveMutation.isPending}>
            Save Closing
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
