'use client'
import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard, EmptyState, LoadingState, StatCard } from '../shared'
import { GuardAvatar } from '../guard-avatar'
import { StatusBadge, SeverityBadge } from '../status-badges'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Users, Star, Phone, Mail, IdCard, Shield, Award, Activity, CheckCircle2,
  AlertTriangle, Siren, Clock, X, MapPin, Camera, Navigation, ChevronRight,
  Calendar, UserCog, FileText, TrendingUp,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { safeFormat as format, safeDistanceToNow } from '@/lib/dates'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import type { Guard, PatrolSession, Incident } from '@/lib/types'

export function GuardsView() {
  // Auto-refresh: 15 second default, invalidates guards + patrols (for on-patrol counts)
  const autoRefresh = useAutoRefresh('guards', 15000, ['guards', 'patrols'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false

  const { data, isLoading } = useQuery({ queryKey: ['guards'], queryFn: api.guards, refetchInterval: refreshInterval })
  const { data: patrolsData } = useQuery({ queryKey: ['patrols', 'active'], queryFn: () => api.patrols(undefined, 'ACTIVE'), refetchInterval: refreshInterval })
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const guards = data?.guards ?? []

  const onDuty = guards.filter((g) => g.isOnline && g.status !== 'OFF_DUTY').length
  const activeGuardIds = new Set((patrolsData?.sessions ?? []).map((s) => s.guardId))
  const onPatrol = activeGuardIds.size
  const offline = guards.filter((g) => !g.isOnline).length
  const avgRating = guards.length ? (guards.reduce((a, g) => a + g.rating, 0) / guards.length).toFixed(1) : '—'

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Security Guards</h2>
          <p className="text-sm text-muted-foreground">Manage and monitor all security personnel.</p>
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

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatCard label="Total Guards" value={guards.length} icon={Users} tone="slate" />
        <StatCard label="On Duty" value={onDuty} icon={Activity} tone="sky" />
        <StatCard label="On Patrol" value={onPatrol} icon={Shield} tone="violet" />
      </div>

      {isLoading ? (
        <LoadingState rows={4} />
      ) : guards.length === 0 ? (
        <SectionCard><EmptyState icon={Users} title="No guards" /></SectionCard>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {guards.map((g) => <GuardCard key={g.id} guard={g} onClick={() => setSelectedId(g.id)} />)}
        </div>
      )}

      {selectedId && <GuardDetailDialog guardId={selectedId} onClose={() => setSelectedId(null)} />}
    </div>
  )
}

function GuardCard({ guard, onClick }: { guard: Guard; onClick: () => void }) {
  return (
    <button onClick={onClick} className="group flex flex-col rounded-xl glass border border-white/10 bg-white/5 p-4 text-left transition-all hover:border-violet-500/40 hover:shadow-md hover:shadow-violet-500/10">
      <div className="flex items-center gap-3">
        <div className="relative">
          <GuardAvatar name={guard.name} color={guard.avatarColor} size="lg" />
          <span className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white ${
            guard.status === 'ON_PATROL' ? 'bg-violet-500' :
            guard.status === 'ON_DUTY' ? 'bg-sky-500' :
            guard.status === 'EMERGENCY' ? 'bg-rose-500' : 'bg-slate-300'
          } dark:border-slate-900`} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-foreground">{guard.name}</p>
          <p className="text-xs text-muted-foreground">{guard.rank} · {guard.employeeId}</p>
          <div className="mt-1 flex items-center gap-1.5">
            <StatusBadge status={guard.status} />
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-800">
        <div className="text-xs text-muted-foreground">
          {guard.shift} shift · {guard.supervisor?.name ?? 'Unassigned'}
        </div>
      </div>
    </button>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// GUARD DETAIL DIALOG — Redesigned
// ═══════════════════════════════════════════════════════════════════════════
function GuardDetailDialog({ guardId, onClose }: { guardId: string; onClose: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['guard', guardId], queryFn: () => api.guard(guardId) })
  const guard = data?.guard
  const sessions = data?.sessions ?? []
  const incidents = data?.incidents ?? []
  const stats = data?.patrolStats

  const [patrolFilter, setPatrolFilter] = React.useState<'all' | 'completed' | 'issues' | 'active' | 'missed'>('all')
  const [selectedPatrolId, setSelectedPatrolId] = React.useState<string | null>(null)

  // ── Compute checkpoint metrics from actual session data ──
  const checkpointMetrics = React.useMemo(() => {
    const total = sessions.reduce((s, p) => s + (p.totalCheckpoints || 0), 0)
    const completed = sessions.reduce((s, p) => s + Math.min(p.completedCount || 0, p.totalCheckpoints || 0), 0)
    const missed = sessions.reduce((s, p) => s + (p.missedCount || 0), 0)
    const late = sessions.reduce((s, p) => s + (p.lateCount || 0), 0)
    const flagged = sessions.reduce((s, p) => s + (p.suspiciousFlags || 0), 0)
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0
    return { total, completed, missed, late, flagged, rate }
  }, [sessions])

  // ── Compute incident metrics ──
  const incidentMetrics = React.useMemo(() => {
    const open = incidents.filter((i) => i.status === 'OPEN' || i.status === 'INVESTIGATING').length
    const resolved = incidents.filter((i) => i.status === 'RESOLVED' || i.status === 'CLOSED').length
    return { total: incidents.length, open, resolved }
  }, [incidents])

  // ── Filter sessions by status ──
  const filteredSessions = React.useMemo(() => {
    if (patrolFilter === 'all') return sessions
    return sessions.filter((s) => {
      if (patrolFilter === 'completed') return s.status === 'COMPLETED'
      if (patrolFilter === 'issues') return s.status === 'COMPLETED_WITH_ISSUES'
      if (patrolFilter === 'active') return s.status === 'ACTIVE'
      if (patrolFilter === 'missed') return s.status === 'INCOMPLETE' || s.status === 'ABORTED'
      return true
    })
  }, [sessions, patrolFilter])

  // ── Status config ──
  const statusConfig: Record<string, { label: string; color: string; bg: string; dot: string }> = {
    ON_PATROL: { label: 'On Patrol', color: 'text-violet-700 dark:text-violet-300', bg: 'bg-violet-500/15', dot: 'bg-violet-500' },
    ON_DUTY: { label: 'On Duty', color: 'text-sky-700 dark:text-sky-300', bg: 'bg-sky-500/15', dot: 'bg-sky-500' },
    OFF_DUTY: { label: 'Off Duty', color: 'text-slate-600 dark:text-slate-400', bg: 'bg-slate-500/15', dot: 'bg-slate-400' },
    EMERGENCY: { label: 'Emergency', color: 'text-rose-700 dark:text-rose-300', bg: 'bg-rose-500/15', dot: 'bg-rose-500' },
  }
  const sc = guard ? (statusConfig[guard.status] ?? statusConfig.OFF_DUTY) : statusConfig.OFF_DUTY

  const patrolFilterTabs = [
    { id: 'all', label: 'All', count: sessions.length },
    { id: 'completed', label: 'Completed', count: sessions.filter(s => s.status === 'COMPLETED').length },
    { id: 'issues', label: 'With Issues', count: sessions.filter(s => s.status === 'COMPLETED_WITH_ISSUES').length },
    { id: 'active', label: 'In Progress', count: sessions.filter(s => s.status === 'ACTIVE').length },
    { id: 'missed', label: 'Missed', count: sessions.filter(s => s.status === 'INCOMPLETE' || s.status === 'ABORTED').length },
  ] as const

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-3xl max-h-[92vh] overflow-hidden p-0 gap-0 flex flex-col" showCloseButton={false}>
          {/* ─── A. Sticky Header ─── */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/90">
            <div className="flex min-w-0 items-center gap-3">
              {guard && (
                <div className="relative shrink-0">
                  <GuardAvatar name={guard.name} color={guard.avatarColor} size="lg" />
                  <span className={cn('absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-slate-950', sc.dot)} />
                </div>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-slate-900 dark:text-white">{guard?.name ?? 'Loading...'}</h2>
                <p className="truncate text-xs text-muted-foreground">
                  {guard ? `${guard.rank} · ${guard.employeeId} · ${guard.shift} shift` : 'Loading guard details...'}
                </p>
                {guard && (
                  <span className={cn('mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider', sc.bg, sc.color)}>
                    <span className={cn('h-1.5 w-1.5 rounded-full', sc.dot)} />
                    {sc.label}
                  </span>
                )}
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={onClose} className="shrink-0">
              <X className="h-4 w-4" />
            </Button>
          </div>

          {/* ─── Single scrollable body ─── */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="space-y-5 px-5 pt-4 pb-8">
              {isLoading || !guard ? (
                <LoadingState rows={6} />
              ) : (
                <>
                  {/* ─── B. Contact & Employment Information ─── */}
                  <section>
                    <SectionLabel icon={IdCard} label="Contact & Employment" />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <InfoTile icon={Mail} label="Email" value={guard.email} />
                      <InfoTile icon={Phone} label="Phone" value={guard.phone ?? '—'} />
                      <InfoTile icon={Calendar} label="Hired" value={guard.hireDate ? format(guard.hireDate, 'dd MMM yyyy') : '—'} />
                    </div>
                    {guard.licenseNumber && (
                      <div className="mt-2">
                        <InfoTile icon={IdCard} label="License Number" value={guard.licenseNumber} />
                      </div>
                    )}
                  </section>

                  {/* ─── C. Patrol Performance Overview ─── */}
                  {stats && (
                    <section>
                      <SectionLabel icon={TrendingUp} label="Patrol Performance" />
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-2">
                        <PerfTile icon={Shield} label="Total Patrols" value={stats.total} tone="slate" />
                        <PerfTile icon={CheckCircle2} label="Completed" value={stats.completed} tone="emerald" />
                      </div>
                      {/* Computed checkpoint metrics from actual session data */}
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-2">
                        <PerfTile icon={Clock} label="Late" value={checkpointMetrics.late} tone="amber" />
                        <PerfTile icon={AlertTriangle} label="Flagged" value={checkpointMetrics.flagged} tone="rose" />
                      </div>
                    </section>
                  )}

                  {/* ─── D. Patrol History ─── */}
                  <section>
                    <SectionLabel icon={FileText} label="Patrol History" />
                    {/* Filter tabs */}
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {patrolFilterTabs.map((t) => (
                        <button
                          key={t.id}
                          onClick={() => setPatrolFilter(t.id)}
                          className={cn(
                            'flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all',
                            patrolFilter === t.id
                              ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-1 ring-violet-500/30'
                              : 'glass border border-slate-200 dark:border-white/10 bg-white/5 text-muted-foreground hover:text-foreground'
                          )}
                        >
                          {t.label}
                          <span className="rounded-full bg-black/10 px-1 text-[9px] dark:bg-white/10">{t.count}</span>
                        </button>
                      ))}
                    </div>

                    {filteredSessions.length === 0 ? (
                      <p className="py-6 text-center text-sm text-muted-foreground">No patrols match this filter.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {filteredSessions.map((s) => (
                          <PatrolHistoryRow key={s.id} session={s} onClick={() => setSelectedPatrolId(s.id)} />
                        ))}
                      </div>
                    )}
                  </section>

                  {/* ─── E. Incident & Verification Summary ─── */}
                  <section>
                    <SectionLabel icon={Siren} label="Incidents & Verifications" />
                    <div className="mb-3 grid grid-cols-3 gap-2">
                      <PerfTile icon={Siren} label="Total Incidents" value={incidentMetrics.total} tone="slate" />
                      <PerfTile icon={AlertTriangle} label="Open" value={incidentMetrics.open} tone="rose" />
                      <PerfTile icon={CheckCircle2} label="Resolved" value={incidentMetrics.resolved} tone="emerald" />
                    </div>
                    {incidents.length === 0 ? (
                      <p className="py-4 text-center text-sm text-muted-foreground">No incidents reported.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {incidents.slice(0, 5).map((i) => (
                          <IncidentRow key={i.id} incident={i} />
                        ))}
                      </div>
                    )}
                  </section>
                </>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── Patrol detail sub-dialog ─── */}
      {selectedPatrolId && (
        <PatrolQuickDetailDialog sessionId={selectedPatrolId} onClose={() => setSelectedPatrolId(null)} />
      )}
    </>
  )
}

// ─── Section label ───────────────────────────────────────────────────────────
function SectionLabel({ icon: Icon, label }: { icon: React.ComponentType<{ className?: string }>; label: string }) {
  return (
    <div className="mb-2.5 flex items-center gap-2">
      <Icon className="h-4 w-4 text-violet-600 dark:text-violet-400" />
      <h3 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">{label}</h3>
    </div>
  )
}

// ─── Compact info tile ───────────────────────────────────────────────────────
function InfoTile({ icon: Icon, label, value, valueClass }: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: string
  valueClass?: string
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white/60 px-3 py-2 dark:border-white/10 dark:bg-white/5">
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground/70" />
      <div className="min-w-0">
        <p className="text-[9px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
        <p className={cn('truncate text-sm font-medium text-foreground', valueClass)}>{value}</p>
      </div>
    </div>
  )
}

// ─── Performance tile ────────────────────────────────────────────────────────
function PerfTile({ icon: Icon, label, value, tone }: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: number | string
  tone: 'emerald' | 'amber' | 'rose' | 'sky' | 'violet' | 'slate'
}) {
  const toneMap = {
    emerald: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
    amber: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
    rose: 'text-rose-600 dark:text-rose-400 bg-rose-500/10',
    sky: 'text-sky-600 dark:text-sky-400 bg-sky-500/10',
    violet: 'text-violet-600 dark:text-violet-400 bg-violet-500/10',
    slate: 'text-slate-600 dark:text-slate-300 bg-slate-500/10',
  }
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white/60 px-3 py-2.5 dark:border-white/10 dark:bg-white/5">
      <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', toneMap[tone])}>
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <p className={cn('text-lg font-bold leading-none', toneMap[tone].split(' ')[0])}>{value}</p>
        <p className="mt-0.5 text-[9px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
      </div>
    </div>
  )
}

// ─── Patrol history row (clickable) ─────────────────────────────────────────
function PatrolHistoryRow({ session, onClick }: { session: PatrolSession; onClick: () => void }) {
  const statusConfig: Record<string, { label: string; class: string }> = {
    COMPLETED: { label: 'Completed', class: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' },
    COMPLETED_WITH_ISSUES: { label: 'Issues', class: 'bg-amber-500/15 text-amber-700 dark:text-amber-400' },
    ACTIVE: { label: 'Active', class: 'bg-violet-500/15 text-violet-700 dark:text-violet-400' },
    INCOMPLETE: { label: 'Incomplete', class: 'bg-rose-500/15 text-rose-700 dark:text-rose-400' },
    ABORTED: { label: 'Aborted', class: 'bg-slate-500/15 text-slate-600 dark:text-slate-400' },
  }
  const sc = statusConfig[session.status] ?? statusConfig.ABORTED
  const cappedCompleted = Math.min(session.completedCount, session.totalCheckpoints)
  const progress = session.totalCheckpoints > 0 ? Math.min(Math.round((cappedCompleted / session.totalCheckpoints) * 100), 100) : 0

  return (
    <button
      onClick={onClick}
      className="group flex w-full items-center gap-3 rounded-lg border border-slate-200 bg-white/60 px-3 py-2.5 text-left transition-all hover:border-violet-500/30 hover:bg-violet-500/5 dark:border-white/10 dark:bg-white/5"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-semibold text-foreground">{session.routeName}</p>
          <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase', sc.class)}>{sc.label}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-0.5"><Clock className="h-3 w-3" />{format(session.startedAt, 'dd MMM, HH:mm')}{session.endedAt && ` → ${format(session.endedAt, 'HH:mm')}`}</span>
          {session.missedCount > 0 && <span className="text-rose-600 dark:text-rose-400">· {session.missedCount} missed</span>}
          {session.lateCount > 0 && <span className="text-amber-600 dark:text-amber-400">· {session.lateCount} late</span>}
          {session.suspiciousFlags > 0 && <span className="text-amber-600 dark:text-amber-400">· {session.suspiciousFlags} flagged</span>}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-sm font-bold text-violet-600 dark:text-violet-400">{cappedCompleted}/{session.totalCheckpoints}</p>
        <p className="text-[9px] text-muted-foreground/70">{progress}%</p>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5" />
    </button>
  )
}

// ─── Incident row ────────────────────────────────────────────────────────────
function IncidentRow({ incident }: { incident: Incident }) {
  const typeIcon: Record<string, React.ComponentType<{ className?: string }>> = {
    THEFT: AlertTriangle, SUSPICIOUS: AlertTriangle, DAMAGE: AlertTriangle,
    FIRE: Siren, ACCIDENT: AlertTriangle, ACCESS: Shield,
    EQUIPMENT: AlertTriangle, HAZARD: AlertTriangle, OTHER: AlertTriangle,
  }
  const Icon = typeIcon[incident.type] ?? AlertTriangle
  const statusClass = incident.status === 'OPEN' ? 'text-rose-600 dark:text-rose-400' :
    incident.status === 'INVESTIGATING' ? 'text-amber-600 dark:text-amber-400' :
    'text-emerald-600 dark:text-emerald-400'

  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white/60 px-3 py-2.5 dark:border-white/10 dark:bg-white/5">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-rose-500/10">
        <Icon className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-semibold text-foreground">{incident.type.replace(/_/g, ' ')}</p>
          <SeverityBadge severity={incident.severity} />
        </div>
        <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">{incident.description}</p>
        <div className="mt-0.5 flex items-center gap-2 text-[10px]">
          <span className={cn('font-medium uppercase', statusClass)}>{incident.status}</span>
          <span className="text-muted-foreground/70">· {safeDistanceToNow(incident.occurredAt)}</span>
          {incident.locationLabel && <span className="text-muted-foreground/70">· {incident.locationLabel}</span>}
        </div>
      </div>
    </div>
  )
}

// ─── Patrol quick detail dialog (opens on top of guard dialog) ──────────────
function PatrolQuickDetailDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['patrol', sessionId], queryFn: () => api.patrol(sessionId) })
  const session = data?.session

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-hidden p-0 gap-0 flex flex-col" showCloseButton={false}>
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-5 py-3 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/90">
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">{session?.routeName ?? 'Loading patrol...'}</h2>
            {session && (
              <p className="text-xs text-muted-foreground">
                {format(session.startedAt, 'dd MMM yyyy, HH:mm')}{session.endedAt && ` → ${format(session.endedAt, 'HH:mm')}`}
              </p>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}><X className="h-4 w-4" /></Button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="space-y-3 px-5 pt-4 pb-8">
            {isLoading || !session ? (
              <LoadingState rows={4} />
            ) : (
              <>
                {/* Summary stats */}
                <div className="grid grid-cols-4 gap-2">
                  <PerfTile icon={CheckCircle2} label="Completed" value={`${Math.min(session.completedCount, session.totalCheckpoints)}/${session.totalCheckpoints}`} tone="emerald" />
                  <PerfTile icon={Clock} label="Late" value={session.lateCount} tone="amber" />
                  <PerfTile icon={AlertTriangle} label="Missed" value={session.missedCount} tone="rose" />
                  <PerfTile icon={Shield} label="Flagged" value={session.suspiciousFlags} tone="amber" />
                </div>

                {/* Checkpoint timeline */}
                <div>
                  <SectionLabel icon={MapPin} label="Checkpoint Verification Timeline" />
                  <div className="space-y-1.5">
                    {session.checkpoints?.map((cp: any, i: number) => {
                      const v = cp.verification
                      const status = v?.status ?? 'PENDING'
                      const timing = v?.timingStatus ?? '—'
                      const statusColor =
                        status === 'VERIFIED' ? 'bg-emerald-500 text-white' :
                        status === 'FLAGGED' ? 'bg-amber-500 text-white' :
                        status === 'MISSED' ? 'bg-rose-500 text-white' :
                        status === 'REJECTED' ? 'bg-rose-500 text-white' :
                        'bg-slate-300 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                      return (
                        <div key={cp.id} className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white/60 px-3 py-2 dark:border-white/10 dark:bg-white/5">
                          <div className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold', statusColor)}>
                            {cp.sequence}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] font-bold text-muted-foreground">{cp.code}</span>
                              <p className="truncate text-sm font-medium text-foreground">{cp.name}</p>
                            </div>
                            {v ? (
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                                <span className="font-medium" style={{ color: status === 'VERIFIED' ? '#16a34a' : status === 'FLAGGED' ? '#d97706' : status === 'MISSED' ? '#dc2626' : undefined }}>{status}</span>
                                <span>· {timing}</span>
                                {v.distanceToCheckpoint != null && <span>· {v.distanceToCheckpoint.toFixed(0)}m</span>}
                                {v.gpsAccuracy != null && <span>· ±{v.gpsAccuracy.toFixed(1)}m GPS</span>}
                                {v.withinGeofence === false && <span className="text-rose-600 dark:text-rose-400">· OUTSIDE GEOFENCE</span>}
                              </div>
                            ) : (
                              <p className="mt-0.5 text-[10px] text-muted-foreground/60">Not yet verified</p>
                            )}
                          </div>
                          {v?.photoUrl && (
                            <img src={v.photoUrl} alt={cp.code} className="h-10 w-14 shrink-0 rounded object-cover" />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Incidents during this patrol */}
                {session.incidents && session.incidents.length > 0 && (
                  <div>
                    <SectionLabel icon={Siren} label="Incidents During Patrol" />
                    <div className="space-y-1.5">
                      {session.incidents.map((inc: any) => (
                        <div key={inc.id} className="flex items-start gap-2 rounded-lg border border-rose-500/20 bg-rose-500/5 px-3 py-2">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                          <div>
                            <p className="text-sm font-medium text-foreground">{inc.type.replace(/_/g, ' ')} · {inc.severity}</p>
                            <p className="text-[11px] text-muted-foreground">{inc.description}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}