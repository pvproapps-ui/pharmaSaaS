import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Package, Edit2, ToggleLeft, ToggleRight, Check } from 'lucide-react';
import { subscriptionApi } from '@/api';
import { SubscriptionPlan } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';

interface PlanFormState {
  name: string;
  description: string;
  monthlyPrice: string;
  yearlyPrice: string;
  amcCharge: string;
  otcCharge: string;
  maxUsers: string;
  maxMedicines: string;
  features: string;
  sortOrder: string;
  /** null = every feature (plans created before entitlements) */
  entitlements: string[] | null;
}

const FEATURE_LABELS: Record<string, string> = {
  ai_assistant: 'Ask PharmaSmart (AI assistant)', ai_bill_reading: 'AI supplier-bill reading', purchase_planning: 'Purchase planning & forecasts',
  multi_branch: 'Branch transfers & consolidated reports', crm: 'Customer reminders, loyalty & retention', insights: 'Automatic business insights',
};

const empty: PlanFormState = {
  name: '', description: '', monthlyPrice: '0', yearlyPrice: '0',
  amcCharge: '0', otcCharge: '0', maxUsers: '', maxMedicines: '',
  features: '', sortOrder: '0', entitlements: null,
};

export function PlansPage() {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<SubscriptionPlan | null>(null);
  const [form, setForm] = useState<PlanFormState>(empty);

  const { data: plans = [], isLoading } = useQuery({
    queryKey: ['subscription-plans'],
    queryFn: () => subscriptionApi.getPlans().then((r) => r.data.data as SubscriptionPlan[]),
  });

  const set = (k: keyof PlanFormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const openCreate = () => { setEditing(null); setForm(empty); setShowForm(true); };
  const openEdit = (p: SubscriptionPlan) => {
    setEditing(p);
    setForm({
      name: p.name,
      description: p.description ?? '',
      monthlyPrice: String(p.monthlyPrice),
      yearlyPrice: String(p.yearlyPrice),
      amcCharge: String(p.amcCharge),
      otcCharge: String(p.otcCharge),
      maxUsers: p.maxUsers != null ? String(p.maxUsers) : '',
      maxMedicines: p.maxMedicines != null ? String(p.maxMedicines) : '',
      features: p.features?.join('\n') ?? '',
      sortOrder: String(p.sortOrder),
      entitlements: (p as SubscriptionPlan & { entitlements?: string[] | null }).entitlements ?? null,
    });
    setShowForm(true);
  };

  const saveMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      editing
        ? subscriptionApi.updatePlan(editing.id, data)
        : subscriptionApi.createPlan(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['subscription-plans'] });
      toast({ title: editing ? 'Plan updated' : 'Plan created', variant: 'success' });
      setShowForm(false);
      setEditing(null);
    },
    onError: () => toast({ title: 'Failed to save plan', variant: 'destructive' }),
  });

  const toggleMutation = useMutation({
    mutationFn: (id: string) => subscriptionApi.togglePlan(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['subscription-plans'] }),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      ...form,
      features: form.features ? form.features.split('\n').map((f) => f.trim()).filter(Boolean) : [],
      // All ticked = no restriction
      entitlements: form.entitlements && form.entitlements.length < Object.keys(FEATURE_LABELS).length ? form.entitlements : null,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Subscription Plans</h1>
          <p className="text-sm text-muted-foreground">Manage pricing plans for branches</p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" />New Plan
        </Button>
      </div>

      {/* Form */}
      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{editing ? 'Edit Plan' : 'Create Plan'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input label="Plan Name *" value={form.name} onChange={set('name')} placeholder="e.g. Basic" required />
                <Input label="Sort Order" type="number" value={form.sortOrder} onChange={set('sortOrder')} />
                <div className="sm:col-span-2">
                  <Input label="Description" value={form.description} onChange={set('description')} placeholder="Brief plan description" />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <Input label="Monthly Price" type="number" step="0.01" value={form.monthlyPrice} onChange={set('monthlyPrice')} />
                <Input label="Yearly Price" type="number" step="0.01" value={form.yearlyPrice} onChange={set('yearlyPrice')} />
                <Input label="AMC Charge" type="number" step="0.01" value={form.amcCharge} onChange={set('amcCharge')} />
                <Input label="OTC Charge (one-time)" type="number" step="0.01" value={form.otcCharge} onChange={set('otcCharge')} />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <Input label="Max Users (blank = unlimited)" type="number" value={form.maxUsers} onChange={set('maxUsers')} placeholder="Unlimited" />
                <Input label="Max Medicines (blank = unlimited)" type="number" value={form.maxMedicines} onChange={set('maxMedicines')} placeholder="Unlimited" />
              </div>

              <fieldset className="rounded-lg border border-border p-3">
                <legend className="text-xs font-medium text-muted-foreground px-1">Paid features in this plan (enforced by the server)</legend>
                <div className="grid sm:grid-cols-2 gap-1.5">
                  {Object.entries(FEATURE_LABELS).map(([k, label]) => {
                    const on = form.entitlements == null || form.entitlements.includes(k);
                    return (
                      <label key={k} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={on} onChange={(e) => setForm((f) => {
                          const cur = f.entitlements ?? Object.keys(FEATURE_LABELS);
                          return { ...f, entitlements: e.target.checked ? [...new Set([...cur, k])] : cur.filter((x) => x !== k) };
                        })} />{label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1">Features (one per line)</label>
                <textarea
                  value={form.features}
                  onChange={set('features')}
                  rows={4}
                  placeholder={"Unlimited sales\nSMS alerts\nMulti-user access"}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                />
              </div>

              <div className="flex gap-2 justify-end">
                <Button variant="outline" type="button" onClick={() => { setShowForm(false); setEditing(null); }}>Cancel</Button>
                <Button type="submit" loading={saveMutation.isPending}>{editing ? 'Update Plan' : 'Create Plan'}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Plans grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-60 rounded-xl bg-muted animate-pulse" />)}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {plans.map((plan: SubscriptionPlan) => (
            <Card key={plan.id} className={`relative ${!plan.isActive ? 'opacity-60' : ''}`}>
              <CardContent className="p-5">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                      <Package className="h-4.5 w-4.5 text-primary" />
                    </div>
                    <div>
                      <p className="font-semibold text-sm">{plan.name}</p>
                      {plan.description && <p className="text-xs text-muted-foreground">{plan.description}</p>}
                    </div>
                  </div>
                  <Badge variant={plan.isActive ? 'success' : 'secondary'}>
                    {plan.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                </div>

                {/* Pricing */}
                <div className="grid grid-cols-2 gap-2 mb-3">
                  <div className="p-2 bg-muted rounded-lg text-center">
                    <p className="text-xs text-muted-foreground">Monthly</p>
                    <p className="text-sm font-bold">${plan.monthlyPrice.toLocaleString()}</p>
                  </div>
                  <div className="p-2 bg-muted rounded-lg text-center">
                    <p className="text-xs text-muted-foreground">Yearly</p>
                    <p className="text-sm font-bold">${plan.yearlyPrice.toLocaleString()}</p>
                  </div>
                </div>

                {/* AMC / OTC */}
                <div className="flex gap-2 text-xs text-muted-foreground mb-3">
                  <span className="bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-full">
                    AMC ${plan.amcCharge}
                  </span>
                  <span className="bg-purple-50 dark:bg-purple-950/30 text-purple-600 dark:text-purple-400 px-2 py-0.5 rounded-full">
                    OTC ${plan.otcCharge}
                  </span>
                  {plan.maxUsers && <span className="bg-muted px-2 py-0.5 rounded-full">{plan.maxUsers} users</span>}
                </div>

                {/* Features */}
                {plan.features && plan.features.length > 0 && (
                  <ul className="space-y-1 mb-3">
                    {plan.features.slice(0, 4).map((f, i) => (
                      <li key={i} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Check className="h-3 w-3 text-emerald-500 flex-shrink-0" />
                        {f}
                      </li>
                    ))}
                    {plan.features.length > 4 && (
                      <li className="text-xs text-muted-foreground pl-4">+{plan.features.length - 4} more</li>
                    )}
                  </ul>
                )}

                <div className="flex items-center gap-2 pt-2 border-t border-border">
                  <button onClick={() => openEdit(plan)} className="p-1 hover:text-primary transition-colors" title="Edit">
                    <Edit2 className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => toggleMutation.mutate(plan.id)}
                    className="p-1 hover:text-primary transition-colors"
                    title={plan.isActive ? 'Deactivate' : 'Activate'}
                  >
                    {plan.isActive
                      ? <ToggleRight className="h-4 w-4 text-emerald-500" />
                      : <ToggleLeft className="h-4 w-4 text-muted-foreground" />}
                  </button>
                </div>
              </CardContent>
            </Card>
          ))}

          {!plans.length && (
            <div className="col-span-full text-center py-12 text-muted-foreground">
              <Package className="h-12 w-12 mx-auto mb-3 opacity-30" />
              <p className="font-medium">No plans yet</p>
              <p className="text-xs mt-1">Create your first subscription plan to start billing branches</p>
              <Button size="sm" className="mt-4" onClick={openCreate}><Plus className="h-3.5 w-3.5" />Create Plan</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
