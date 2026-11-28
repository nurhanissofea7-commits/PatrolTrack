'use client'
import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard, EmptyState, LoadingState } from '../shared'
import { GuardAvatar } from '../guard-avatar'
import { StatusBadge } from '../status-badges'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { FileText, CheckCircle2, AlertTriangle, XCircle, Clock, Printer } from 'lucide-react'
import { safeFormat as format } from '@/lib/dates'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import type { PatrolSession } from '@/lib/types'

const STATUS_TABS = ['ALL', 'COMPLETED', 'COMPLETED_WITH_ISSUES', 'INCOMPLETE'] as const

export function ReportsView() {
  const [tab, setTab] = React.useState<typeof STATUS_TABS[number]>('ALL')
  const [selectedId, setSelectedId] = React.useState<string | null>(null)

  // Auto-refresh: 30 second default
  const autoRefresh = useAutoRefresh('reports', 30000, ['reports'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false

  // Fetch ALL completed/with-issues/incomplete patrols for the "ALL" tab.
  // The API only accepts one status at a time, so we fetch all 3 and combine them.
  const { data: completedData } = useQuery({ queryKey: ['reports', 'COMPLETED'], queryFn: () => api.patrols(undefined, 'COMPLETED'), refetchInterval: refreshInterval })
  const { data: issuesData } = useQuery({ queryKey: ['reports', 'COMPLETED_WITH_ISSUES'], queryFn: () => api.patrols(undefined, 'COMPLETED_WITH_ISSUES'), refetchInterval: refreshInterval })
  const { data: incompleteData } = useQuery({ queryKey: ['reports', 'INCOMPLETE'], queryFn: () => api.patrols(undefined, 'INCOMPLETE'), refetchInterval: refreshInterval })

  // For specific tabs, just fetch that status
  const { data: specificData, isLoading } = useQuery({
    queryKey: ['reports', tab],
    queryFn: () => api.patrols(undefined, tab),
    enabled: tab !== 'ALL',
    refetchInterval: refreshInterval,
  })

  // Combine all sessions for the "ALL" tab
  const sessions = tab === 'ALL'
    ? [
        ...(completedData?.sessions ?? []),
        ...(issuesData?.sessions ?? []),
        ...(incompleteData?.sessions ?? []),
      ].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    : (specificData?.sessions ?? [])

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Digital Patrol Reports</h2>
          <p className="text-sm text-muted-foreground">Auto-generated reports for completed patrols.</p>
        </div>
        <div className="flex items-center gap-3">
          <RefreshControl
            intervalMs={autoRefresh.intervalMs}
            onIntervalChange={autoRefresh.updateInterval}
            onManualRefresh={autoRefresh.manualRefresh}
            lastUpdated={autoRefresh.lastUpdated}
            isRefreshing={autoRefresh.isRefreshing}
            connectionOk={autoRefresh.connectionOk}
            isEnabled={autoRefresh.isEnabled}
          />
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof STATUS_TABS[number])}>
            <TabsList>
              {STATUS_TABS.map((t) => (
                <TabsTrigger key={t} value={t} className="text-xs">{t === 'ALL' ? 'All' : t === 'COMPLETED_WITH_ISSUES' ? 'With Issues' : t.charAt(0) + t.slice(1).toLowerCase()}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </div>

      {isLoading ? (
        <LoadingState rows={4} />
      ) : sessions.length === 0 ? (
        <SectionCard><EmptyState icon={FileText} title="No reports" description="Completed patrol reports will appear here." /></SectionCard>
      ) : (
        <div className="grid gap-3">
          {sessions.map((s) => <ReportCard key={s.id} session={s} onClick={() => setSelectedId(s.id)} />)}
        </div>
      )}

      {selectedId && <ReportDialog sessionId={selectedId} onClose={() => setSelectedId(null)} />}
    </div>
  )
}

function ReportCard({ session, onClick }: { session: PatrolSession; onClick: () => void }) {
  const statusColor = session.status === 'COMPLETED' ? 'violet' : session.status === 'COMPLETED_WITH_ISSUES' ? 'amber' : 'rose'
  return (
    <button onClick={onClick} className="flex items-center gap-4 glass rounded-xl border border-white/10 bg-white/5 p-4 text-left transition-all hover:border-violet-500/40 hover:shadow-md hover:shadow-violet-500/10">
      <GuardAvatar name={session.guardName} color={session.guardColor} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate font-semibold text-foreground">{session.routeName}</p>
          <Badge variant="outline" className={`text-[10px] border-${statusColor}-500/30 bg-${statusColor}-500/10 text-${statusColor}-700 dark:text-${statusColor}-300`}>
            {session.status.replace(/_/g, ' ')}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">{session.guardName} · {format(session.startedAt, 'dd MMM yyyy, HH:mm')}{session.durationMin && ` · ${session.durationMin} min`}</p>
        {session.report && <p className="mt-1 line-clamp-1 text-[11px] text-muted-foreground/70">{session.report}</p>}
      </div>
      <div className="hidden items-center gap-3 text-xs sm:flex">
        <span className="flex items-center gap-1 text-violet-600"><CheckCircle2 className="h-3.5 w-3.5" />{session.completedCount}</span>
        {session.missedCount > 0 && <span className="flex items-center gap-1 text-rose-600"><XCircle className="h-3.5 w-3.5" />{session.missedCount}</span>}
        {session.suspiciousFlags > 0 && <span className="flex items-center gap-1 text-amber-600"><AlertTriangle className="h-3.5 w-3.5" />{session.suspiciousFlags}</span>}
      </div>
    </button>
  )
}

function ReportDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['patrol', sessionId], queryFn: () => api.patrol(sessionId) })
  const session = data?.session

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between gap-3 pr-8">
            <span>Digital Patrol Report</span>
            <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="mr-1.5 h-3.5 w-3.5" />Print</Button>
          </DialogTitle>
          <DialogDescription>{session ? `${session.routeName} · ${session.guardName}` : 'Loading...'}</DialogDescription>
        </DialogHeader>

        {isLoading || !session ? (
          <LoadingState rows={4} />
        ) : (
          <div className="space-y-4">
            {/* Report header */}
            <div className="glass rounded-xl border border-white/10 bg-white/5 p-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Field label="Guard" value={session.guardName} />
                <Field label="Route" value={session.routeName} />
                <Field label="Date" value={format(session.startedAt, 'dd MMM yyyy')} />
                {/* HIDDEN — Duration (uncomment to show)
                <Field label="Duration" value={session.durationMin ? `${session.durationMin} min` : '—'} />
                */}
                <Field label="Started" value={format(session.startedAt, 'HH:mm:ss')} />
                <Field label="Ended" value={session.endedAt ? format(session.endedAt, 'HH:mm:ss') : '—'} />
                <Field label="Checkpoints" value={`${session.completedCount}/${session.totalCheckpoints}`} />
                <Field label="Status" value={session.status.replace(/_/g, ' ')} />
              </div>
            </div>

            {/* Summary stats */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <SummaryBox label="Completed" value={session.completedCount} tone="violet" icon={CheckCircle2} />
              <SummaryBox label="Missed" value={session.missedCount} tone="rose" icon={XCircle} />
              <SummaryBox label="Late" value={session.lateCount} tone="amber" icon={Clock} />
              <SummaryBox label="Flagged" value={session.suspiciousFlags} tone="rose" icon={AlertTriangle} />
            </div>

            {/* Report body */}
            {session.report && (
              <div className="rounded-lg border border-violet-500/20 bg-violet-500/5 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-violet-700 dark:text-violet-400">Report Summary</p>
                <p className="mt-1.5 text-sm leading-relaxed text-foreground">{session.report}</p>
              </div>
            )}

            {session.notes && (
              <div>
                <p className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground/70">Guard Notes</p>
                <p className="glass rounded-lg border border-white/10 bg-white/5 p-3 text-sm text-foreground">{session.notes}</p>
              </div>
            )}

            {/* Checkpoint verifications */}
            <div>
              <h4 className="mb-2 text-sm font-semibold text-foreground">Checkpoint Verifications</h4>
              <div className="max-h-[300px] space-y-2 overflow-y-auto pr-2">
                  {session.checkpoints?.map((c: any) => {
                    const v = c.verification
                    return (
                      <div key={c.id} className="glass rounded-lg border border-white/10 bg-white/5 p-3 text-sm">
                        <div className="flex items-start gap-3">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{c.sequence}</span>
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-foreground">{c.code} · {c.name}</p>
                            {v ? (
                              <p className="mt-0.5 text-[11px] text-muted-foreground/70">
                                {/* HIDDEN — Timestamp (uncomment to show)
                                {format(v.capturedAt, 'dd MMM, HH:mm:ss')} ·&nbsp;
                                */}
                                {/* HIDDEN — Distance (uncomment to show)
                                {v.distanceToCheckpoint >= 0 ? `${Math.round(v.distanceToCheckpoint)}m` : 'no GPS'} ·&nbsp;
                                */}
                                {v.timingStatus.replace(/_/g, ' ')} ·
                                {' '}<span className={`${v.status === 'VERIFIED' ? 'text-violet-600' : v.status === 'FLAGGED' ? 'text-amber-600' : 'text-rose-600'}`}>{v.status}</span>
                              </p>
                            ) : (
                              <p className="mt-0.5 text-[11px] text-muted-foreground/70">Not verified</p>
                            )}
                          </div>
                          {v?.photoUrl && <img src={v.photoUrl} alt={c.code} className="h-12 w-16 shrink-0 rounded object-cover" />}
                        </div>
                      </div>
                    )
                  })}
              </div>
            </div>

            {/* Incidents */}
            {session.incidents && session.incidents.length > 0 && (
              <div className="mt-4">
                <h4 className="mb-2 text-sm font-semibold text-foreground">Incidents Reported</h4>
                <div className="space-y-2">
                  {session.incidents.map((i) => (
                    <div key={i.id} className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium text-foreground">{i.type.replace(/_/g, ' ')} · {i.severity}</p>
                        <Badge variant="outline" className="shrink-0 text-[10px]">{i.status}</Badge>
                      </div>
                      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{i.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
      <p className="text-sm font-medium text-foreground">{value}</p>
    </div>
  )
}

function SummaryBox({ label, value, tone, icon: Icon }: { label: string; value: number; tone: string; icon: React.ComponentType<{ className?: string }> }) {
  const toneClass = tone === 'violet' ? 'text-violet-600 dark:text-violet-400' : tone === 'amber' ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'
  return (
    <div className="glass rounded-lg border border-white/10 bg-white/5 p-3">
      <div className="flex items-center justify-between">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
        <Icon className={`h-4 w-4 ${toneClass}`} />
      </div>
      <p className={`mt-0.5 text-xl font-bold ${toneClass}`}>{value}</p>
    </div>
  )
}