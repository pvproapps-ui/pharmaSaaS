import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, Save } from 'lucide-react';
import { hrApi } from '@/api';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Panel, PillTabs, Th, Td, Empty, toastError } from '@/components/shared/PageBits';
import { ATTENDANCE, ATTENDANCE_KEYS, daysOf, monthLabel, thisMonth, timeOf, todayStr } from './hrShared';

interface Row {
  user: { id: string; empId: string; name: string; role: string; designation: string | null };
  attendance: { status: string; checkIn: string | null; checkOut: string | null; notes: string | null } | null;
  isWeeklyOff: boolean;
}
interface Register { month: string; staff: { id: string; name: string; empId: string }[]; grid: Record<string, Record<string, string>> }

/** Managers: mark a day for everyone, or see the month register */
export function AttendanceTab() {
  const [view, setView] = useState<'day' | 'month'>('day');
  const [date, setDate] = useState(todayStr());
  const [month, setMonth] = useState(thisMonth());
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <PillTabs value={view} onChange={setView} options={[{ value: 'day', label: 'Mark a day' }, { value: 'month', label: 'Month register' }]} />
        <div className="w-44 ml-auto">
          {view === 'day'
            ? <Input type="date" value={date} max={todayStr()} onChange={(e) => e.target.value && setDate(e.target.value)} />
            : <Input type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} />}
        </div>
      </div>
      {view === 'day' ? <DayView date={date} /> : <MonthView month={month} onPick={(d) => { setDate(d); setView('day'); }} />}
    </div>
  );
}

function DayView({ date }: { date: string }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['hr-att-day', date], queryFn: () => hrApi.dayAttendance(date).then((r) => r.data.data as { date: string; rows: Row[] }) });
  const [marks, setMarks] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!data) return;
    setMarks(Object.fromEntries(data.rows.map((r) => [r.user.id, r.attendance?.status ?? (r.isWeeklyOff ? 'WEEK_OFF' : '')])));
  }, [data]);
  const changed = data?.rows.filter((r) => marks[r.user.id] && marks[r.user.id] !== r.attendance?.status) ?? [];
  const save = useMutation({
    mutationFn: () => hrApi.markAttendance(date, changed.map((r) => ({ userId: r.user.id, status: marks[r.user.id] }))),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['hr-att-day'] }); qc.invalidateQueries({ queryKey: ['hr-att-month'] }); toast({ title: r.data.message, variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const markAll = () => setMarks((m) => Object.fromEntries((data?.rows ?? []).map((r) => [r.user.id, m[r.user.id] || 'PRESENT'])));

  return (
    <Panel title={`Attendance — ${new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`}
      subtitle="Check-ins made by employees appear here. Unmarked employees can be filled in with one tap."
      actions={<div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={markAll}><CheckCheck className="h-3.5 w-3.5" /> Rest present</Button>
        <Button size="sm" disabled={!changed.length} loading={save.isPending} onClick={() => save.mutate()}><Save className="h-3.5 w-3.5" /> Save{changed.length ? ` (${changed.length})` : ''}</Button>
      </div>}>
      {isLoading || !data ? <Empty>Loading…</Empty> : data.rows.length === 0 ? <Empty>No active employees.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50"><tr><Th>Employee</Th><Th>In / out</Th><Th>Status</Th></tr></thead>
            <tbody className="divide-y divide-border">
              {data.rows.map((r) => (
                <tr key={r.user.id}>
                  <Td><p className="font-medium">{r.user.name}</p><p className="text-xs text-muted-foreground">{r.user.designation ?? r.user.role.replace('_', ' ').toLowerCase()} · {r.user.empId}</p></Td>
                  <Td className="text-xs whitespace-nowrap">{r.attendance?.checkIn ? `${timeOf(r.attendance.checkIn)} – ${timeOf(r.attendance.checkOut)}` : '—'}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {ATTENDANCE_KEYS.map((k) => (
                        <button key={k} onClick={() => setMarks({ ...marks, [r.user.id]: k })} title={ATTENDANCE[k].label}
                          className={`min-w-8 rounded-md px-2 py-1 text-xs font-semibold border transition ${marks[r.user.id] === k ? `${ATTENDANCE[k].cls} border-current` : 'border-border text-muted-foreground hover:bg-muted'}`}>
                          {ATTENDANCE[k].short}
                        </button>
                      ))}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="px-4 py-2 border-t border-border text-[11px] text-muted-foreground flex flex-wrap gap-x-3">
        {ATTENDANCE_KEYS.map((k) => <span key={k}><b>{ATTENDANCE[k].short}</b> {ATTENDANCE[k].label}</span>)}
      </div>
    </Panel>
  );
}

function MonthView({ month, onPick }: { month: string; onPick: (date: string) => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['hr-att-month', month], queryFn: () => hrApi.monthAttendance(month).then((r) => r.data.data as Register) });
  const dates = daysOf(month);
  return (
    <Panel title={`Register — ${monthLabel(month)}`} subtitle="Click a date to mark it.">
      {isLoading || !data ? <Empty>Loading…</Empty> : (
        <div className="overflow-x-auto">
          <table className="text-xs">
            <thead className="bg-muted/50">
              <tr>
                <th className="sticky left-0 bg-muted px-3 py-2 text-left font-medium">Employee</th>
                {dates.map((d) => <th key={d} className="px-1 py-2 font-medium"><button className="hover:text-primary" onClick={() => onPick(d)}>{Number(d.slice(8))}</button></th>)}
                <th className="px-2 py-2 font-medium">P</th><th className="px-2 py-2 font-medium">A</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.staff.map((u) => {
                const g = data.grid[u.id] ?? {};
                const count = (s: string) => Object.values(g).filter((x) => x === s).length;
                return (
                  <tr key={u.id}>
                    <td className="sticky left-0 bg-card px-3 py-1.5 font-medium whitespace-nowrap">{u.name}</td>
                    {dates.map((d) => (
                      <td key={d} className="px-0.5 py-1 text-center">
                        {g[d] ? <span className={`inline-block min-w-6 rounded px-0.5 py-0.5 font-semibold ${ATTENDANCE[g[d]]?.cls}`}>{ATTENDANCE[g[d]]?.short}</span> : <span className="text-muted-foreground/40">·</span>}
                      </td>
                    ))}
                    <td className="px-2 text-center">{count('PRESENT') + count('HALF_DAY') / 2}</td>
                    <td className="px-2 text-center">{count('ABSENT') + count('UNPAID_LEAVE')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
