import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Building2, Users, Pill, ShoppingCart, ToggleLeft, ToggleRight, Trash2, CreditCard, Search } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { branchApi } from '@/api';
import { Branch } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { formatDate } from '@/lib/utils';
import { BillingModal } from '@/components/forms/BillingModal';
import { SubscriptionBadge } from '@/components/shared/SubscriptionBadge';
import { OrganizationsCard } from './OrganizationsCard';

const branchSchema = z.object({
  name: z.string().min(2, 'Name required'),
  code: z.string().min(2, 'Code required').toUpperCase(),
  address: z.string().optional(),
  contact: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  currency: z.string().default('USD'),
  symbol: z.string().default('$'),
  adminName: z.string().optional(),
  adminEmail: z.string().email().optional().or(z.literal('')),
  adminPassword: z.string().optional(),
});

type BranchForm = z.infer<typeof branchSchema>;

export function BranchesPage() {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [billingBranch, setBillingBranch] = useState<Branch | null>(null);

  const { data: branches = [], isLoading } = useQuery({
    queryKey: ['branches'],
    queryFn: () => branchApi.getAll().then((r) => r.data.data),
  });

  const createMutation = useMutation({
    mutationFn: (data: BranchForm) => branchApi.create(data as Record<string, unknown>),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['branches'] });
      toast({ title: 'Branch created', variant: 'success' });
      setShowForm(false);
      reset();
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast({ title: 'Error', description: err?.response?.data?.message, variant: 'destructive' });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (id: string) => branchApi.toggleStatus(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['branches'] }); },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => branchApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['branches'] });
      toast({ title: 'Branch deleted', variant: 'success' });
    },
    onError: () => toast({ title: 'Cannot delete branch with data', variant: 'destructive' }),
  });

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<BranchForm>({
    resolver: zodResolver(branchSchema),
    defaultValues: { currency: 'USD', symbol: '$' },
  });

  const filtered = branches.filter((b: Branch) =>
    b.name.toLowerCase().includes(search.toLowerCase()) || b.code.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Branches</h1>
          <p className="text-sm text-muted-foreground">{branches.length} total branches</p>
        </div>
        <Button size="sm" onClick={() => setShowForm(true)}>
          <Plus className="h-3.5 w-3.5" />New Branch
        </Button>
      </div>

      {/* Create form */}
      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Create New Branch</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit((d) => createMutation.mutate(d))} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input label="Branch Name *" placeholder="e.g. Downtown Pharmacy" error={errors.name?.message} {...register('name')} />
                <Input label="Branch Code *" placeholder="e.g. DTP-001" error={errors.code?.message} {...register('code')} />
                <Input label="Address" placeholder="Branch address" {...register('address')} />
                <Input label="Contact" placeholder="Phone number" {...register('contact')} />
                <Input label="Email" type="email" placeholder="branch@example.com" {...register('email')} />
                <div className="grid grid-cols-2 gap-2">
                  <Input label="Currency" placeholder="USD" {...register('currency')} />
                  <Input label="Symbol" placeholder="$" {...register('symbol')} />
                </div>
              </div>
              <div className="border-t border-border pt-4">
                <p className="text-sm font-medium text-muted-foreground mb-3">Branch Admin Account (Optional)</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input label="Admin Name" placeholder="Admin Name" {...register('adminName')} />
                  <Input label="Admin Email" type="email" placeholder="admin@branch.com" {...register('adminEmail')} />
                  <Input label="Admin Password" type="password" placeholder="Min 8 chars" {...register('adminPassword')} />
                </div>
              </div>
              <div className="flex gap-2 justify-end">
                <Button variant="outline" type="button" onClick={() => { setShowForm(false); reset(); }}>Cancel</Button>
                <Button type="submit" loading={isSubmitting}>Create Branch</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Search */}
      <div className="relative sm:max-w-xs">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search branches..."
          className="w-full h-9 pl-8 pr-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      {/* Branch cards */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-40 rounded-xl bg-muted animate-pulse" />)}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((branch: Branch) => {
            const sub = branch.subscription;
            const daysLeft = sub ? Math.ceil((new Date(sub.endDate).getTime() - Date.now()) / 86400000) : null;
            const isExpiringSoon = sub?.status === 'ACTIVE' && daysLeft !== null && daysLeft <= 30;
            const isGrace = sub?.status === 'GRACE';
            const urgentBorder = isExpiringSoon || isGrace;

            return (
              <Card key={branch.id} className={`relative overflow-hidden ${urgentBorder ? 'ring-1 ring-amber-400' : ''}`}>
                <div className={`absolute top-0 left-0 right-0 h-1 ${branch.isActive ? 'bg-emerald-500' : 'bg-red-500'}`} />
                <CardContent className="p-5">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                        <Building2 className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <p className="font-semibold text-sm">{branch.name}</p>
                        <p className="text-xs text-muted-foreground font-mono">{branch.code}</p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <Badge variant={branch.isActive ? 'success' : 'destructive'}>
                        {branch.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                      <SubscriptionBadge sub={sub} />
                    </div>
                  </div>

                  {branch.address && <p className="text-xs text-muted-foreground mb-3 truncate">{branch.address}</p>}

                  <div className="grid grid-cols-3 gap-2 mb-4">
                    <div className="text-center p-2 bg-muted rounded-lg">
                      <Users className="h-3.5 w-3.5 mx-auto text-muted-foreground mb-0.5" />
                      <p className="text-sm font-bold">{branch._count?.users || 0}</p>
                      <p className="text-xs text-muted-foreground">Users</p>
                    </div>
                    <div className="text-center p-2 bg-muted rounded-lg">
                      <Pill className="h-3.5 w-3.5 mx-auto text-muted-foreground mb-0.5" />
                      <p className="text-sm font-bold">{branch._count?.medicines || 0}</p>
                      <p className="text-xs text-muted-foreground">Meds</p>
                    </div>
                    <div className="text-center p-2 bg-muted rounded-lg">
                      <ShoppingCart className="h-3.5 w-3.5 mx-auto text-muted-foreground mb-0.5" />
                      <p className="text-sm font-bold">{branch._count?.sales || 0}</p>
                      <p className="text-xs text-muted-foreground">Sales</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <p className="text-xs text-muted-foreground flex-1">Created {formatDate(branch.createdAt)}</p>
                    <button
                      onClick={() => setBillingBranch(branch)}
                      className="p-1 hover:text-primary transition-colors"
                      title="Manage Billing"
                    >
                      <CreditCard className={`h-4 w-4 ${urgentBorder ? 'text-amber-500' : ''}`} />
                    </button>
                    <button
                      onClick={() => toggleMutation.mutate(branch.id)}
                      className="p-1 hover:text-primary transition-colors"
                      title={branch.isActive ? 'Deactivate' : 'Activate'}
                    >
                      {branch.isActive ? <ToggleRight className="h-4 w-4 text-emerald-500" /> : <ToggleLeft className="h-4 w-4 text-muted-foreground" />}
                    </button>
                    <button
                      onClick={() => { if (confirm('Delete this branch? This is permanent.')) deleteMutation.mutate(branch.id); }}
                      className="p-1 hover:text-destructive transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
          {!filtered.length && (
            <div className="col-span-full text-center py-12 text-muted-foreground">
              <Building2 className="h-12 w-12 mx-auto mb-3 opacity-30" />
              <p>No branches found</p>
            </div>
          )}
        </div>
      )}

      {billingBranch && (
        <BillingModal
          branch={billingBranch}
          onClose={() => {
            setBillingBranch(null);
            qc.invalidateQueries({ queryKey: ['branches'] });
          }}
        />
      )}
      <OrganizationsCard branches={branches} />
    </div>
  );
}
