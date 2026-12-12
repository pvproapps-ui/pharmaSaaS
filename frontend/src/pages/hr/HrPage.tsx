import { useSearchParams } from 'react-router-dom';
import { UsersRound } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { PageHeader, PillTabs } from '@/components/shared/PageBits';
import { MyHrTab } from './MyHrTab';
import { AttendanceTab } from './AttendanceTab';
import { PayrollTab } from './PayrollTab';
import { AdvancesTab } from './AdvancesTab';
import { SalaryTab } from './SalaryTab';

type Tab = 'me' | 'attendance' | 'payroll' | 'advances' | 'salary';

/** HR & payroll. Everyone: own attendance and payslips. Managers: attendance. Admins: salary, advances, payroll. */
export function HrPage() {
  const role = useAuthStore((s) => s.user?.role) || '';
  const isManager = ['BRANCH_ADMIN', 'MASTER_ADMIN', 'MANAGER'].includes(role);
  const isAdmin = ['BRANCH_ADMIN', 'MASTER_ADMIN'].includes(role);
  const tabs: { value: Tab; label: string }[] = [
    { value: 'me', label: 'My attendance & pay' },
    ...(isManager ? [{ value: 'attendance' as const, label: 'Attendance' }] : []),
    ...(isAdmin ? [
      { value: 'payroll' as const, label: 'Payroll' },
      { value: 'advances' as const, label: 'Advances & adjustments' },
      { value: 'salary' as const, label: 'Salary setup' },
    ] : []),
  ];
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab') as Tab | null;
  const tab: Tab = tabs.some((t) => t.value === requested) ? requested! : isManager ? 'attendance' : 'me';

  return (
    <div className="space-y-5 page-enter">
      <PageHeader icon={UsersRound} title="HR & Payroll" subtitle="Attendance, salaries, advances and payslips" />
      {tabs.length > 1 && <PillTabs value={tab} onChange={(v) => setParams({ tab: v }, { replace: true })} options={tabs} />}
      {tab === 'me' && <MyHrTab />}
      {tab === 'attendance' && <AttendanceTab />}
      {tab === 'payroll' && <PayrollTab />}
      {tab === 'advances' && <AdvancesTab />}
      {tab === 'salary' && <SalaryTab />}
    </div>
  );
}
