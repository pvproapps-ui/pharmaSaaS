import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, UserCog, Trash2, ChevronLeft, ChevronRight, ToggleLeft, ToggleRight, Edit } from 'lucide-react';
import { employeeApi } from '@/api';
import { EmployeeForm } from '@/components/forms/EmployeeForm';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { formatDate, getInitials } from '@/lib/utils';

interface Employee {
  id: string;
  empId: string;
  name: string;
  email: string;
  role: string;
  contact?: string;
  address?: string;
  details?: string;
  status: boolean;
  createdAt: string;
  image?: string;
}

export function EmployeesPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editEmployee, setEditEmployee] = useState<Employee | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['employees', { search, role, page }],
    queryFn: () => employeeApi.getAll({ search: search || undefined, role: role || undefined, page, limit: 20 }).then((r) => r.data),
  });

  const toggleMutation = useMutation({
    mutationFn: (id: string) => employeeApi.toggleStatus(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['employees'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => employeeApi.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['employees'] }); toast({ title: 'Employee deleted', variant: 'success' }); },
  });

  const employees: Employee[] = data?.data || [];
  const meta = data?.meta;

  const roleColors: Record<string, 'default' | 'secondary' | 'warning' | 'success'> = {
    BRANCH_ADMIN: 'default',
    MANAGER: 'warning',
    SALESMAN: 'success',
  };

  return (
    <>
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Employees</h1>
            <p className="text-sm text-muted-foreground">{meta?.total || 0} employees</p>
          </div>
          <Button size="sm" onClick={() => { setEditEmployee(null); setFormOpen(true); }}>
            <Plus className="h-3.5 w-3.5" />Add Employee
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search employees..."
              className="w-full h-9 pl-8 pr-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring" />
          </div>
          <select value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}
            className="h-9 px-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring">
            <option value="">All Roles</option>
            <option value="BRANCH_ADMIN">Branch Admin</option>
            <option value="MANAGER">Manager</option>
            <option value="SALESMAN">Salesman</option>
          </select>
        </div>

        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Employee</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Role</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Contact</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Status</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden lg:table-cell">Joined</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isLoading
                    ? Array.from({ length: 6 }).map((_, i) => <tr key={i}>{Array.from({ length: 6 }).map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-muted rounded animate-pulse" /></td>)}</tr>)
                    : employees.map((e) => (
                      <tr key={e.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            {e.image ? (
                              <img src={`/uploads/${e.image}`} alt="" className="w-8 h-8 rounded-full object-cover" />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center text-xs font-bold text-violet-600">
                                {getInitials(e.name)}
                              </div>
                            )}
                            <div>
                              <p className="font-medium">{e.name}</p>
                              <p className="text-xs text-muted-foreground">{e.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <Badge variant={roleColors[e.role] || 'secondary'}>{e.role.replace('_', ' ')}</Badge>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground hidden sm:table-cell">{e.contact || '—'}</td>
                        <td className="px-4 py-3 text-center">
                          <Badge variant={e.status ? 'success' : 'destructive'}>{e.status ? 'Active' : 'Inactive'}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right text-xs text-muted-foreground hidden lg:table-cell">{formatDate(e.createdAt)}</td>
                        <td className="px-4 py-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button className="p-1 hover:text-primary" onClick={() => { setEditEmployee(e); setFormOpen(true); }}>
                              <Edit className="h-4 w-4" />
                            </button>
                            <button onClick={() => toggleMutation.mutate(e.id)} className="p-1 hover:text-primary">
                              {e.status ? <ToggleRight className="h-4 w-4 text-emerald-500" /> : <ToggleLeft className="h-4 w-4" />}
                            </button>
                            <button onClick={() => { if (confirm('Delete employee?')) deleteMutation.mutate(e.id); }} className="p-1 hover:text-destructive">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  }
                  {!isLoading && employees.length === 0 && (
                    <tr><td colSpan={6} className="text-center py-12 text-muted-foreground"><UserCog className="h-12 w-12 mx-auto mb-3 opacity-30" /><p>No employees found</p></td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {meta && meta.totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-border">
                <p className="text-xs text-muted-foreground">Page {page} of {meta.totalPages}</p>
                <div className="flex gap-1">
                  <Button variant="outline" size="icon" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}><ChevronLeft className="h-4 w-4" /></Button>
                  <Button variant="outline" size="icon" onClick={() => setPage(p => p + 1)} disabled={page >= meta.totalPages}><ChevronRight className="h-4 w-4" /></Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <EmployeeForm
        open={formOpen}
        onClose={() => { setFormOpen(false); setEditEmployee(null); }}
        employee={editEmployee}
      />
    </>
  );
}
