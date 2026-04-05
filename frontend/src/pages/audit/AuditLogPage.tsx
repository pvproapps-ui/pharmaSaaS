import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck, Search } from 'lucide-react';
import { auditLogApi } from '@/api';
import { AuditLog, AuditAction } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const ACTION_COLORS: Record<AuditAction, string> = {
  CREATE: 'bg-emerald-100 text-emerald-700',
  UPDATE: 'bg-blue-100 text-blue-700',
  DELETE: 'bg-red-100 text-red-700',
  LOGIN: 'bg-indigo-100 text-indigo-700',
  LOGOUT: 'bg-gray-100 text-gray-600',
  EXPORT: 'bg-purple-100 text-purple-700',
  IMPORT: 'bg-yellow-100 text-yellow-700',
  ADJUST: 'bg-orange-100 text-orange-700',
  PAYMENT: 'bg-teal-100 text-teal-700',
};

export function AuditLogPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [entity, setEntity] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', page, action, entity, from, to],
    queryFn: () => auditLogApi.getAll({
      page,
      limit: 50,
      action: action || undefined,
      entity: entity || undefined,
      from: from || undefined,
      to: to || undefined,
    }).then((r) => r.data),
  });

  const logs: AuditLog[] = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-6 page-enter">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-primary" />
          Audit Log
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">Complete history of all user actions in the system</p>
      </div>

      {/* Filters */}
      <div className="bg-card border border-border rounded-2xl p-4 flex flex-wrap gap-3">
        <select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}
          className="h-9 px-3 text-sm rounded-lg border border-input bg-background">
          <option value="">All Actions</option>
          {(['CREATE','UPDATE','DELETE','LOGIN','LOGOUT','EXPORT','IMPORT','ADJUST','PAYMENT'] as AuditAction[]).map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }}
            placeholder="Entity (Sale, Medicine...)"
            className="h-9 pl-8 pr-3 text-sm rounded-lg border border-input bg-background" />
        </div>
        <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }}
          className="h-9 px-3 text-sm rounded-lg border border-input bg-background" />
        <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }}
          className="h-9 px-3 text-sm rounded-lg border border-input bg-background" />
        {(action || entity || from || to) && (
          <Button variant="outline" size="sm" onClick={() => { setAction(''); setEntity(''); setFrom(''); setTo(''); setPage(1); }}>
            Clear Filters
          </Button>
        )}
      </div>

      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-8 text-center text-muted-foreground">Loading audit logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground">No audit logs found</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">Date & Time</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">User</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground">Action</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">Entity</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">Description</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-sm">{log.userName || '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${ACTION_COLORS[log.action] || 'bg-gray-100 text-gray-600'}`}>
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium">{log.entity}</span>
                      {log.entityId && <p className="text-[10px] text-muted-foreground font-mono">{log.entityId.slice(0, 8)}...</p>}
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground max-w-xs truncate" title={log.description ?? ''}>
                      {log.description || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground font-mono">{log.ipAddress || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {meta && meta.total > 50 && (
          <div className="px-4 py-3 border-t border-border flex items-center justify-between text-sm text-muted-foreground">
            <span>{meta.total} total records</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>Prev</Button>
              <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={page * 50 >= meta.total}>Next</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
