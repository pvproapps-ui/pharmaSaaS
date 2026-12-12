import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { hrApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Panel, Th, Td, Empty, toastError } from '@/components/shared/PageBits';
import { WEEKDAYS } from './hrShared';

interface Profile {
  designation: string | null; dateOfJoining: string | null; basicSalary: number; hra: number; otherAllowance: number;
  pfEnabled: boolean; esiEnabled: boolean; professionalTax: number; weeklyOff: number | null;
  bankName: string | null; bankAccountNo: string | null; ifsc: string | null; pan: string | null; uan: string | null; esiNo: string | null;
}
interface Emp { id: string; empId: string; name: string; role: string; status: boolean; email: string; profile: Profile | null; monthlyGross: number }
type Form = Record<keyof Profile, string | boolean>;

const blank: Form = {
  designation: '', dateOfJoining: '', basicSalary: '', hra: '', otherAllowance: '', pfEnabled: false, esiEnabled: false, professionalTax: '',
  weeklyOff: '0', bankName: '', bankAccountNo: '', ifsc: '', pan: '', uan: '', esiNo: '',
};

/** Admins: salary structure, statutory flags and bank details per employee */
export function SalaryTab() {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const money = (v: number) => formatCurrency(v, symbol);
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({ queryKey: ['hr-employees'], queryFn: () => hrApi.employees().then((r) => r.data.data as Emp[]) });
  const [edit, setEdit] = useState<{ emp: Emp; form: Form } | null>(null);

  const open = (emp: Emp) => setEdit({
    emp,
    form: emp.profile
      ? (Object.fromEntries(Object.entries(emp.profile).filter(([k]) => k in blank).map(([k, v]) => [k, typeof v === 'boolean' ? v : v == null ? '' : String(v)])) as Form)
      : { ...blank },
  });
  const save = useMutation({
    mutationFn: () => hrApi.saveProfile(edit!.emp.id, { ...edit!.form, weeklyOff: edit!.form.weeklyOff === '' ? null : Number(edit!.form.weeklyOff) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['hr-employees'] }); setEdit(null); toast({ title: 'Salary details saved', variant: 'success' }); },
    onError: (e) => toastError(e),
  });

  const f = edit?.form;
  const set = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setEdit((s) => s && { ...s, form: { ...s.form, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value } });
  const gross = f ? (Number(f.basicSalary) || 0) + (Number(f.hra) || 0) + (Number(f.otherAllowance) || 0) : 0;

  return (
    <Panel title="Salary structure" subtitle="Monthly amounts. Pay is pro-rated on calendar days for loss-of-pay days.">
      {isLoading ? <Empty>Loading…</Empty> : data.length === 0 ? <Empty>No employees yet — add them under Employees.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50"><tr><Th>Employee</Th><Th>Designation</Th><Th right>Basic</Th><Th right>HRA</Th><Th right>Other</Th><Th right>Monthly gross</Th><Th>Statutory</Th><Th /></tr></thead>
            <tbody className="divide-y divide-border">
              {data.map((e) => (
                <tr key={e.id} className={e.status ? '' : 'opacity-50'}>
                  <Td><p className="font-medium">{e.name}</p><p className="text-xs text-muted-foreground">{e.empId}{!e.status && ' · inactive'}</p></Td>
                  <Td>{e.profile?.designation ?? '—'}</Td>
                  <Td right>{e.profile ? money(e.profile.basicSalary) : '—'}</Td>
                  <Td right>{e.profile ? money(e.profile.hra) : '—'}</Td>
                  <Td right>{e.profile ? money(e.profile.otherAllowance) : '—'}</Td>
                  <Td right className="font-semibold">{e.monthlyGross ? money(e.monthlyGross) : <Badge variant="warning">not set</Badge>}</Td>
                  <Td className="text-xs">{[e.profile?.pfEnabled && 'PF', e.profile?.esiEnabled && 'ESI', e.profile?.professionalTax && `PT ${money(e.profile.professionalTax)}`].filter(Boolean).join(' · ') || '—'}</Td>
                  <Td><Button size="sm" variant="outline" onClick={() => open(e)}><Pencil className="h-3 w-3" /> Edit</Button></Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={!!edit} onClose={() => setEdit(null)} size="lg" title={edit ? `Salary — ${edit.emp.name}` : ''}>
        {f && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Input label="Designation" value={f.designation as string} onChange={set('designation')} />
              <Input label="Date of joining" type="date" value={f.dateOfJoining as string} onChange={set('dateOfJoining')} />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Input label={`Basic (${symbol}/month)`} type="number" min={0} value={f.basicSalary as string} onChange={set('basicSalary')} />
              <Input label="HRA" type="number" min={0} value={f.hra as string} onChange={set('hra')} />
              <Input label="Other allowance" type="number" min={0} value={f.otherAllowance as string} onChange={set('otherAllowance')} />
            </div>
            <p className="text-sm">Monthly gross: <b>{money(gross)}</b></p>
            <div className="grid grid-cols-2 gap-3 items-end">
              <Select label="Weekly off (paid)" value={f.weeklyOff as string} onChange={set('weeklyOff')} options={[{ value: '', label: 'No fixed weekly off' }, ...WEEKDAYS.map((d, i) => ({ value: String(i), label: d }))]} />
              <Input label={`Professional tax (${symbol}/month)`} type="number" min={0} value={f.professionalTax as string} onChange={set('professionalTax')} />
            </div>
            <div className="flex flex-wrap gap-5 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.pfEnabled as boolean} onChange={set('pfEnabled')} /> Deduct PF (12% of basic, capped at ₹15,000 basic)</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={f.esiEnabled as boolean} onChange={set('esiEnabled')} /> Deduct ESI (0.75% while gross ≤ ₹21,000)</label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Input label="Bank" value={f.bankName as string} onChange={set('bankName')} />
              <Input label="Account no." value={f.bankAccountNo as string} onChange={set('bankAccountNo')} />
              <Input label="IFSC" value={f.ifsc as string} onChange={set('ifsc')} placeholder="SBIN0001234" />
              <Input label="PAN" value={f.pan as string} onChange={set('pan')} placeholder="ABCDE1234F" />
              <Input label="UAN (PF)" value={f.uan as string} onChange={set('uan')} />
              <Input label="ESI no." value={f.esiNo as string} onChange={set('esiNo')} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
              <Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
            </div>
          </div>
        )}
      </Dialog>
    </Panel>
  );
}
