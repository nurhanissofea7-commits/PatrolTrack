'use client'
import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard, EmptyState, LoadingState } from '../shared'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ScrollText, User, Calendar, Globe, Monitor } from 'lucide-react'
import { safeFormat as format } from '@/lib/dates'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import type { AuditLog } from '@/lib/types'

const ACTION_TONE: Record<string, string> = {
  USER_LOGIN: 'text-violet-600 bg-violet-500/10',
  LOGIN_FAILED: 'text-rose-600 bg-rose-500/10',
  PATROL_START: 'text-violet-600 bg-violet-500/10',
  PATROL_END: 'text-violet-600 bg-violet-500/10',
  CHECKPOINT_VERIFIED: 'text-violet-600 bg-violet-500/10',
  CHECKPOINT_REJECTED: 'text-rose-600 bg-rose-500/10',
  CHECKPOINT_MISSED: 'text-amber-600 bg-amber-500/10',
  INCIDENT_SUBMIT: 'text-amber-600 bg-amber-500/10',
  SOS_ACTIVATED: 'text-rose-600 bg-rose-500/10',
  SOS_RESOLVED: 'text-violet-600 bg-violet-500/10',
  SCHEDULE_CREATE: 'text-sky-600 bg-sky-500/10',
  SETTINGS_UPDATE: 'text-violet-600 bg-violet-500/10',
  USER_MODIFY: 'text-violet-600 bg-violet-500/10',
}

export function AuditView() {
  // Auto-refresh: 30 second default, invalidates audit logs
  const autoRefresh = useAutoRefresh('audit', 30000, ['audit'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false
  const { data, isLoading } = useQuery({ queryKey: ['audit'], queryFn: api.audit, refetchInterval: refreshInterval })
  const logs = data?.logs ?? []

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Audit Logs</h2>
          <p className="text-sm text-muted-foreground">System activity and security event records.</p>
        </div>
        <RefreshControl
          intervalMs={autoRefresh.intervalMs}
          onIntervalChange={autoRefresh.updateInterval}
          onManualRefresh={autoRefresh.manualRefresh}
          lastUpdated={autoRefresh.lastUpdated}
          isRefreshing={autoRefresh.isRefreshing}
          connectionOk={autoRefresh.connectionOk}
          isEnabled={autoRefresh.isEnabled}
        />
      </div>

      {isLoading ? (
        <LoadingState rows={6} />
      ) : logs.length === 0 ? (
        <SectionCard><EmptyState icon={ScrollText} title="No audit logs" /></SectionCard>
      ) : (
        <SectionCard bodyClassName="p-0">
          <ScrollArea className="h-[640px]">
            <Table>
              <TableHeader className="glass sticky top-0 border-b border-white/10 bg-white/5">
                <TableRow>
                  <TableHead className="w-[180px]">Action</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead className="w-[140px]">IP / Device</TableHead>
                  <TableHead className="w-[150px] text-right">Timestamp</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold ${ACTION_TONE[l.action] ?? 'text-muted-foreground bg-slate-500/10'}`}>
                        {l.action.replace(/_/g, ' ')}
                      </span>
                    </TableCell>
                    <TableCell className="font-medium text-foreground">{l.userName}</TableCell>
                    <TableCell className="max-w-md">
                      <span className="text-xs text-muted-foreground">{l.details}</span>
                      {l.entity && <Badge variant="outline" className="ml-2 text-[9px]">{l.entity}</Badge>}
                    </TableCell>
                    <TableCell>
                      <div className="space-y-0.5 text-[10px] text-muted-foreground/70">
                        {l.ip && <p className="flex items-center gap-1"><Globe className="h-2.5 w-2.5" />{l.ip}</p>}
                        {l.deviceInfo && <p className="flex items-center gap-1"><Monitor className="h-2.5 w-2.5" />{l.deviceInfo.slice(0, 24)}</p>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right text-[11px] text-muted-foreground">{format(l.createdAt, 'dd MMM, HH:mm:ss')}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>
        </SectionCard>
      )}
    </div>
  )
}