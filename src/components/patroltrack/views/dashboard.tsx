'use client'
import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { Users, ClipboardCheck, CheckCircle2, AlertTriangle, Siren, CalendarClock, ShieldCheck, Radio, Volume2, Clock, MapPin, Camera, Navigation, XCircle } from 'lucide-react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { StatCard, SectionCard, LoadingState } from '../shared'
import { LiveMap } from '../live-map'
import { GuardAvatar } from '../guard-avatar'
import { StatusBadge, TimingBadge, VerificationBadge } from '../status-badges'
import { Progress } from '@/components/ui/progress'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import { formatDistanceToNow } from 'date-fns'
import { safeFormat as safeFormatDate, safeDistanceToNow as safeFormatDistance } from '@/lib/dates'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import type { DashboardStats, PatrolSession, AppNotification, Checkpoint, Verification } from '@/lib/types'

export function DashboardView({ liveGuards: realtimeGuards, onSelectGuard, onNavigate }: {
  liveGuards: any[]
  onSelectGuard: (id: string) => void
  onNavigate: (v: 'live' | 'patrols' | 'incidents' | 'analytics' | 'notifications' | 'schedules') => void
}) {
  // Auto-refresh: 10 second default, invalidates dashboard + patrols + notifications + guards
  const autoRefresh = useAutoRefresh('dashboard', 10000, ['dashboard', 'patrols', 'notifications', 'guards'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false

  const { data: stats, isLoading: statsLoading } = useQuery({ queryKey: ['dashboard'], queryFn: api.dashboard, refetchInterval: refreshInterval })
  const { data: patrolsData } = useQuery({ queryKey: ['patrols', 'active'], queryFn: () => api.patrols(undefined, 'ACTIVE'), refetchInterval: refreshInterval })
  const { data: notifData } = useQuery({ queryKey: ['notifications'], queryFn: api.notifications, refetchInterval: refreshInterval })
  const { data: guardsData } = useQuery({ queryKey: ['guards'], queryFn: api.guards, refetchInterval: refreshInterval })

  const activePatrols = patrolsData?.sessions ?? []
  const notifications = (notifData?.notifications ?? []).slice(0, 6)

  // Active patrol widget state
  const [selectedPatrolId, setSelectedPatrolId] = React.useState<string | null>(null)
  const [patrolFilter, setPatrolFilter] = React.useState<'all' | 'on_time' | 'at_risk' | 'delayed'>('all')

  // Determine patrol health status
  const getPatrolHealth = (p: PatrolSession): 'on_time' | 'at_risk' | 'delayed' => {
    if (p.missedCount > 0) return 'delayed'
    if (p.lateCount > 0 || p.suspiciousFlags > 0) return 'at_risk'
    return 'on_time'
  }

  // Filter active patrols by health status
  const filteredPatrols = activePatrols.filter((p) => {
    if (patrolFilter === 'all') return true
    return getPatrolHealth(p) === patrolFilter
  })

  // Sort patrols by urgency: Delayed > At Risk > On Track
  const healthOrder = { delayed: 0, at_risk: 1, on_time: 2 }
  const sortedPatrols = [...filteredPatrols].sort((a, b) => {
    return healthOrder[getPatrolHealth(a)] - healthOrder[getPatrolHealth(b)]
  })

  // Cross-reference guard GPS data
  const getGuardGps = (guardId: string) => {
    const g = (guardsData?.guards ?? []).find((g) => g.id === guardId)
    if (!g) return null
    return {
      lat: g.currentLat,
      lng: g.currentLng,
      accuracy: g.currentAccuracy,
      lastLocationAt: g.lastLocationAt,
      battery: g.batteryLevel,
    }
  }

  // Merge Firebase guards (with GPS) with realtime Socket.IO guards
  const liveGuards = React.useMemo(() => {
    const apiGuards = (guardsData?.guards ?? [])
      .filter((g) => g.currentLat != null && g.currentLng != null)
      .map((g) => ({
        guardId: g.id,
        guardName: g.name,
        lat: g.currentLat,
        lng: g.currentLng,
        accuracy: g.currentAccuracy ?? 6,
        status: g.status,
        patrolId: null,
        routeName: null,
        battery: g.batteryLevel ?? 100,
        lastUpdate: g.lastLocationAt ? new Date(g.lastLocationAt).getTime() : Date.now(),
      }))
    const merged = new Map<string, any>()
    for (const g of apiGuards) merged.set(g.guardId, g)
    for (const g of realtimeGuards) {
      if (!String(g.guardId).startsWith('seed-')) merged.set(g.guardId, g)
    }
    return Array.from(merged.values())
  }, [guardsData, realtimeGuards])

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {/* Greeting banner */}
      <div className={cn(
        'overflow-hidden rounded-xl border p-6 shadow-lg transition-colors',
        /* Light mode: subtle lavender-to-light-purple gradient with strong contrast */
        'bg-gradient-to-br from-violet-100 via-violet-50 to-fuchsia-100 border-violet-200/70 text-slate-900 shadow-violet-500/10',
        /* Dark mode: ORIGINAL appearance — unchanged */
        'dark:bg-gradient-to-br dark:from-violet-900/40 dark:via-slate-900/40 dark:to-fuchsia-900/30 dark:border-white/10 dark:text-white dark:shadow-2xl dark:shadow-violet-500/10',
        /* Frosted glass effect — kept for both modes */
        'glass'
      )}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-violet-700 dark:text-violet-300">Operations Dashboard</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Sentinel Security — Live Operations</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Real-time guard tracking, checkpoint verification and incident monitoring across all sites.</p>
          </div>
          <div className="flex flex-col items-end gap-3">
            {/* Auto-refresh control */}
            <RefreshControl
              intervalMs={autoRefresh.intervalMs}
              onIntervalChange={autoRefresh.updateInterval}
              onManualRefresh={autoRefresh.manualRefresh}
              lastUpdated={autoRefresh.lastUpdated}
              isRefreshing={autoRefresh.isRefreshing}
              connectionOk={autoRefresh.connectionOk}
              isEnabled={autoRefresh.isEnabled}
            />
            <div className="flex items-center gap-4">
            <div className={cn(
              'glass rounded-lg border px-4 py-2 text-center',
              /* Light mode: solid white with violet accent border + subtle shadow */
              'bg-white/95 border-violet-200 shadow-sm shadow-violet-500/5',
              /* Dark mode: original translucent */
              'dark:bg-white/5 dark:border-white/10 dark:shadow-none'
            )}>
              <p className="text-2xl font-bold text-violet-700 dark:text-violet-300">{stats?.guardsOnPatrol ?? '—'}</p>
              <p className="text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-300">On Patrol</p>
            </div>
            <div className={cn(
              'glass rounded-lg border px-4 py-2 text-center',
              'bg-white/95 border-sky-200 shadow-sm shadow-sky-500/5',
              'dark:bg-white/5 dark:border-white/10 dark:shadow-none'
            )}>
              <p className="text-2xl font-bold text-sky-700 dark:text-sky-400">{stats?.guardsOnDuty ?? '—'}</p>
              <p className="text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-300">On Duty</p>
            </div>
            <div className={cn(
              'glass rounded-lg border px-4 py-2 text-center',
              'bg-white/95 border-rose-200 shadow-sm shadow-rose-500/5',
              'dark:bg-white/5 dark:border-white/10 dark:shadow-none'
            )}>
              <p className="text-2xl font-bold text-rose-700 dark:text-rose-400">{stats?.activeEmergencies ?? '0'}</p>
              <p className="text-[10px] uppercase tracking-wider text-slate-600 dark:text-slate-300">Emergencies</p>
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* Overview cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 xl:grid-cols-6">
        {statsLoading ? (
          Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-black/5 dark:bg-white/5" />)
        ) : (
          <>
            <StatCard label="Guards On Duty" value={stats?.guardsOnDuty ?? 0} sub={`of ${stats?.totalGuards ?? 0} total`} icon={Users} tone="sky" />
            <StatCard label="Active Patrols" value={stats?.activePatrols ?? 0} sub={`${stats?.completedPatrols ?? 0} completed`} icon={ClipboardCheck} tone="violet" />
            <StatCard label="Completed Patrols" value={stats?.completedPatrols ?? 0} sub="past sessions" icon={CheckCircle2} tone="violet" />
            <StatCard label="Missed Checkpoints" value={stats?.missedCheckpoints ?? 0} sub={`${stats?.lateCheckpoints ?? 0} late`} icon={AlertTriangle} tone="amber" />
            <StatCard label="Open Incidents" value={stats?.openIncidents ?? 0} sub={`${stats?.flaggedSubmissions ?? 0} flagged`} icon={Siren} tone="rose" />
            <StatCard label="Scheduled Today" value={stats?.scheduledToday ?? 0} sub="upcoming" icon={CalendarClock} tone="violet" />
          </>
        )}
      </div>

      {/* Option C — Active Patrols + Notifications side-by-side, equal width (1 col each) */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Grid 1 — Active Patrols (left, equal width) */}
        <div className="grid gap-6">
          {/* HIDDEN — Live map preview (uncomment to show)
          <SectionCard
            title="Live Guard Map"
            description="Real-time positions of all active guards"
            action={<button onClick={() => onNavigate('live')} className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-400">View full map →</button>}
          >
            <LiveMap
              checkpoints={[]}
              liveGuards={liveGuards}
              selectedGuardId={null}
              onSelectGuard={onSelectGuard}
              showGeofences={false}
              showRoutePath={false}
              className="h-[340px]"
            />
          </SectionCard>
          */}

          {/* Active Patrols — real-time monitoring widget */}
          <SectionCard
            title="Active Patrols"
            description={`Real-time monitoring of ongoing patrols · ${activePatrols.length} active`}
            action={activePatrols.length > 0 ? (
              <button onClick={() => onNavigate('schedules')} className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-400">
                View All Patrols →
              </button>
            ) : undefined}
          >
            {/* Filter tabs */}
            {activePatrols.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {([
                  { id: 'all', label: 'All', count: activePatrols.length },
                  { id: 'delayed', label: 'Delayed', count: activePatrols.filter(p => getPatrolHealth(p) === 'delayed').length },
                  { id: 'at_risk', label: 'At Risk', count: activePatrols.filter(p => getPatrolHealth(p) === 'at_risk').length },
                  { id: 'on_time', label: 'On Track', count: activePatrols.filter(p => getPatrolHealth(p) === 'on_time').length },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setPatrolFilter(t.id)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all',
                      patrolFilter === t.id
                        ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-1 ring-violet-500/30'
                        : 'glass border border-white/10 bg-white/5 text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {t.label}
                    <span className="ml-0.5 rounded-full bg-black/10 px-1 text-[9px] dark:bg-white/10">{t.count}</span>
                  </button>
                ))}
              </div>
            )}

            {filteredPatrols.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {activePatrols.length === 0 ? 'No active patrols right now.' : 'No patrols match this filter.'}
              </p>
            ) : (
              <>
                {/* Show max 5 patrol cards */}
                <div className="space-y-2">
                  {sortedPatrols.slice(0, 5).map((p) => (
                    <ActivePatrolRow
                      key={p.id}
                      patrol={p}
                      guardGps={getGuardGps(p.guardId)}
                      onClick={() => setSelectedPatrolId(p.id)}
                    />
                  ))}
                </div>
                {/* Show "more patrols" indicator */}
                {sortedPatrols.length > 5 && (
                  <button
                    onClick={() => onNavigate('schedules')}
                    className="mt-3 flex w-full items-center justify-center gap-1 rounded-lg border border-black/10 bg-black/5 py-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground hover:border-violet-500/30 dark:border-white/10 dark:bg-white/5"
                  >
                    +{sortedPatrols.length - 5} more active patrol{sortedPatrols.length - 5 > 1 ? 's' : ''} — View All →
                  </button>
                )}
              </>
            )}
          </SectionCard>
        </div>

        {/* Grid 2 — Notifications (right, equal width, beside Grid 1) */}
        <div className="grid gap-6">
          {/* Notifications */}
          <SectionCard
            title="Recent Notifications"
            description="Latest alerts and events"
            action={<button onClick={() => onNavigate('notifications')} className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-400">View all →</button>}
          >
            <ScrollArea className="h-[340px] pr-3">
              <div className="space-y-2">
                {notifications.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">No notifications</p>
                ) : (
                  notifications.map((n) => <NotificationRow key={n.id} n={n} />)
                )}
              </div>
            </ScrollArea>
          </SectionCard>

          {/* HIDDEN — Verification Accuracy section (uncomment to show)
          <SectionCard
            title="Verification Accuracy"
            description="Checkpoint verification outcomes"
            action={<button onClick={() => onNavigate('analytics')} className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-400">Analytics →</button>}
          >
            {statsLoading ? <LoadingState rows={4} /> : <VerificationAccuracy stats={stats!} />}
          </SectionCard>
          */}
        </div>
      </div>

      {/* Active Patrol Detail Dialog */}
      {selectedPatrolId && (
        <ActivePatrolDetailDialog
          patrolId={selectedPatrolId}
          onClose={() => setSelectedPatrolId(null)}
          onNavigate={onNavigate}
        />
      )}
    </div>
  )
}

// Icon mapping — same Lucide icons as the notifications page for consistency
const NOTIF_ICON: Record<string, { icon: React.ComponentType<{ className?: string }>; color: string }> = {
  SOS: { icon: Siren, color: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
  INCIDENT: { icon: AlertTriangle, color: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  MISSED_CHECKPOINT: { icon: AlertTriangle, color: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
  LATE_CHECKPOINT: { icon: Clock, color: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  INVALID_VERIFICATION: { icon: ShieldCheck, color: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
  SUSPICIOUS: { icon: ShieldCheck, color: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  PATROL_STARTING: { icon: Radio, color: 'bg-sky-500/15 text-sky-600 dark:text-sky-400' },
  PATROL_COMPLETE: { icon: ClipboardCheck, color: 'bg-violet-500/15 text-violet-600 dark:text-violet-400' },
  GUARD_OFFLINE: { icon: Radio, color: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' },
  ANNOUNCEMENT: { icon: Volume2, color: 'bg-violet-500/15 text-violet-600 dark:text-violet-400' },
}

function NotificationRow({ n }: { n: AppNotification }) {
  const isEmergency = n.type === 'SOS'
  const meta = NOTIF_ICON[n.type] ?? NOTIF_ICON.ANNOUNCEMENT
  const Icon = meta.icon
  return (
    <div className={cn(
      'glass flex items-start gap-3 rounded-lg border p-3 transition-all',
      isEmergency
        ? 'border-rose-500/40 bg-rose-500/5'
        : !n.read
          ? 'border-violet-500/20 bg-violet-500/5'
          : 'border-white/10 bg-white/5'
    )}>
      <div className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md', meta.color)}>
        <Icon className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className={cn('truncate text-sm', !n.read ? 'font-bold text-foreground' : 'font-medium text-foreground')}>{n.title}</p>
          {!n.read && <span className="h-2 w-2 shrink-0 rounded-full bg-violet-500" />}
        </div>
        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.message}</p>
        <div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground/70">
          <span>{safeFormatDistance(n.createdAt)}</span>
          {n.priority === 'CRITICAL' && (
            <span className="rounded bg-rose-500/20 px-1 py-0.5 font-bold text-rose-600 dark:text-rose-400">CRITICAL</span>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Patrol Health Badge ────────────────────────────────────────────────────
function PatrolHealthBadge({ patrol }: { patrol: PatrolSession }) {
  const health = patrol.missedCount > 0 ? 'delayed' : (patrol.lateCount > 0 || patrol.suspiciousFlags > 0) ? 'at_risk' : 'on_time'
  const config = {
    on_time: { label: 'On Track', badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 ring-emerald-500/25' },
    at_risk: { label: 'At Risk', badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-amber-500/25' },
    delayed: { label: 'Delayed', badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 ring-rose-500/25' },
  }
  const c = config[health]
  return (
    <span className={cn('glass inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1', c.badge)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', health === 'on_time' ? 'bg-emerald-500' : health === 'at_risk' ? 'bg-amber-500' : 'bg-rose-500')} />
      {c.label}
    </span>
  )
}

// ─── Active Patrol Row (clickable card) ──────────────────────────────────────
function ActivePatrolRow({ patrol, guardGps, onClick }: {
  patrol: PatrolSession
  guardGps: { lat: number; lng: number; accuracy: number; lastLocationAt: string; battery: number } | null
  onClick: () => void
}) {
  const progress = patrol.totalCheckpoints ? Math.round((patrol.completedCount / patrol.totalCheckpoints) * 100) : 0
  const pending = patrol.totalCheckpoints - patrol.completedCount - patrol.missedCount
  return (
    <button
      onClick={onClick}
      className="glass group w-full rounded-xl border border-white/10 bg-white/5 p-3 text-left transition-all hover:border-violet-500/30 hover:shadow-md hover:shadow-violet-500/5"
    >
      {/* Row 1: Avatar + Name + Health badge */}
      <div className="flex items-center gap-2.5">
        <GuardAvatar name={patrol.guardName} color={patrol.guardColor} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{patrol.routeName}</p>
          <p className="truncate text-[11px] text-muted-foreground">{patrol.guardName}</p>
        </div>
        <PatrolHealthBadge patrol={patrol} />
      </div>

      {/* Row 2: Progress bar */}
      <div className="mt-2.5">
        <div className="mb-1 flex items-center justify-between text-[10px]">
          <span className="text-muted-foreground">{patrol.completedCount}/{patrol.totalCheckpoints} checkpoints</span>
          <span className="font-medium text-foreground">{progress}%</span>
        </div>
        <Progress value={progress} className="h-1.5" />
      </div>

      {/* Row 3: Stats + time */}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
        <span className="flex items-center gap-0.5"><CheckCircle2 className="h-2.5 w-2.5 text-violet-400" />{patrol.completedCount} done</span>
        {pending > 0 && <span className="flex items-center gap-0.5"><Clock className="h-2.5 w-2.5 text-sky-400" />{pending} pending</span>}
        {patrol.lateCount > 0 && <span className="flex items-center gap-0.5"><AlertTriangle className="h-2.5 w-2.5 text-amber-500" />{patrol.lateCount} late</span>}
        {patrol.missedCount > 0 && <span className="flex items-center gap-0.5"><XCircle className="h-2.5 w-2.5 text-rose-500" />{patrol.missedCount} missed</span>}
        <span className="ml-auto text-muted-foreground/70">{safeFormatDistance(patrol.startedAt)}</span>
      </div>

      {/* Row 4: GPS indicator (if available) */}
      {guardGps?.lastLocationAt && (
        <div className="mt-1.5 flex items-center gap-1 text-[9px] text-muted-foreground/50">
          <MapPin className="h-2.5 w-2.5" />
          GPS: {safeFormatDistance(guardGps.lastLocationAt)}
          {guardGps.battery != null && <span className="ml-1">· {guardGps.battery}% battery</span>}
        </div>
      )}
    </button>
  )
}

// ─── Active Patrol Detail Dialog ─────────────────────────────────────────────
function ActivePatrolDetailDialog({ patrolId, onClose, onNavigate }: {
  patrolId: string
  onClose: () => void
  onNavigate: (v: 'live' | 'patrols' | 'incidents' | 'analytics' | 'notifications' | 'schedules') => void
}) {
  const { data, isLoading } = useQuery({ queryKey: ['patrol', patrolId], queryFn: () => api.patrol(patrolId) })
  const session = data?.session

  const checkpoints = (session?.checkpoints ?? []) as (Checkpoint & { verification: Verification | null })[]

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {session?.routeName ?? 'Patrol'}
            {session && <PatrolHealthBadge patrol={session} />}
          </DialogTitle>
          <DialogDescription>
            {session ? `${session.guardName} · started ${safeFormatDate(session.startedAt, 'dd MMM yyyy, HH:mm')}` : 'Loading...'}
          </DialogDescription>
        </DialogHeader>

        {isLoading || !session ? (
          <LoadingState rows={4} />
        ) : (
          <div className="space-y-4">
            {/* Summary stats */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <DetailStat label="Progress" value={`${session.completedCount}/${session.totalCheckpoints}`} />
              <DetailStat label="Completed" value={String(session.completedCount)} tone="violet" />
              <DetailStat label="Late" value={String(session.lateCount)} tone={session.lateCount ? 'amber' : undefined} />
              <DetailStat label="Missed" value={String(session.missedCount)} tone={session.missedCount ? 'rose' : undefined} />
            </div>

            {/* Patrol info */}
            <div className="glass rounded-lg border border-white/10 bg-white/5 p-3">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Guard</p>
                  <p className="font-medium text-foreground">{session.guardName}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Started</p>
                  <p className="font-medium text-foreground">{safeFormatDate(session.startedAt, 'dd MMM, HH:mm')}</p>
                </div>
                {session.durationMin && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Duration</p>
                    <p className="font-medium text-foreground">{session.durationMin} min</p>
                  </div>
                )}
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Status</p>
                  <StatusBadge status={session.status} />
                </div>
              </div>
            </div>

            {/* Checkpoint timeline */}
            <div>
              <h4 className="mb-2 text-sm font-semibold text-foreground">Checkpoint Timeline</h4>
              <div className="space-y-1.5">
                {checkpoints.map((c) => {
                  const v = c.verification
                  const isDone = v && (v.status === 'VERIFIED' || v.status === 'FLAGGED')
                  return (
                    <div key={c.id} className={cn(
                      'glass rounded-lg border p-2.5',
                      isDone ? 'border-violet-500/20 bg-violet-500/5' :
                      v?.status === 'MISSED' ? 'border-rose-500/20 bg-rose-500/5' :
                      'border-white/10 bg-white/5'
                    )}>
                      <div className="flex items-center gap-2">
                        <span className={cn(
                          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold',
                          isDone ? 'bg-violet-500 text-white' :
                          v?.status === 'MISSED' ? 'bg-rose-500 text-white' :
                          'bg-slate-200 text-muted-foreground dark:bg-slate-700'
                        )}>
                          {isDone ? <CheckCircle2 className="h-3 w-3" /> : c.sequence}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-foreground">{c.code} · {c.name}</p>
                          {v ? (
                            <div className="space-y-0.5">
                              <p className="text-[10px] text-muted-foreground/70">
                                {v.capturedAt ? safeFormatDate(v.capturedAt, 'HH:mm:ss') : '—'} ·
                                {' '}{v.distanceToCheckpoint >= 0 ? `${Math.round(v.distanceToCheckpoint)}m` : 'no GPS'} ·
                                {' '}{v.timingStatus.replace(/_/g, ' ')}
                              </p>
                              {v.arrivalConfirmedAt && (
                                <p className="flex items-center gap-1 text-[9px] text-sky-500">
                                  <MapPin className="h-2 w-2" /> Arrived: {safeFormatDate(v.arrivalConfirmedAt, 'HH:mm:ss')}
                                </p>
                              )}
                              {v.elapsedTimeSec != null && (
                                <p className={cn('text-[9px]', v.timeAnomaly ? 'text-rose-500 font-medium' : 'text-muted-foreground/50')}>
                                  Elapsed: {v.elapsedTimeSec}s{v.timeAnomaly ? ' ⚠ Flagged for review' : ''}
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="text-[10px] text-muted-foreground/70">Pending</p>
                          )}
                        </div>
                        {v?.status && (
                          <VerificationBadge status={v.status} />
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Actions — HIDDEN (uncomment to show)
            <div className="flex gap-2">
              <Button className="flex-1 bg-violet-600 hover:bg-violet-700" onClick={() => { onNavigate('live'); onClose() }}>
                <Navigation className="mr-1.5 h-4 w-4" /> View Live Location
              </Button>
              <Button variant="outline" className="flex-1" onClick={() => { onNavigate('patrols'); onClose() }}>
                <ClipboardCheck className="mr-1.5 h-4 w-4" /> View Patrol Record
              </Button>
            </div>
            */}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

// ─── Detail Stat ─────────────────────────────────────────────────────────────
function DetailStat({ label, value, tone }: { label: string; value: string; tone?: 'amber' | 'rose' | 'violet' }) {
  const toneClass = tone === 'violet' ? 'text-violet-600 dark:text-violet-400' : tone === 'amber' ? 'text-amber-600 dark:text-amber-400' : tone === 'rose' ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'
  return (
    <div className="glass rounded-lg border border-white/10 bg-white/5 p-2 text-center">
      <p className={cn('text-lg font-bold', toneClass)}>{value}</p>
      <p className="text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
    </div>
  )
}

// Verification Accuracy component (currently hidden from dashboard — uncomment the SectionCard above to show)
function VerificationAccuracy({ stats }: { stats: DashboardStats }) {
  const v = stats.verification
  const rows = [
    { label: 'True Acceptance', value: v.trueAcceptance, tone: 'bg-violet-500', desc: 'Legitimate verifications accepted' },
    { label: 'True Rejection', value: v.trueRejection, tone: 'bg-slate-500', desc: 'Invalid submissions rejected' },
    { label: 'False Acceptance', value: v.falseAcceptance, tone: 'bg-rose-500', desc: 'Invalid submissions wrongly accepted' },
    { label: 'False Rejection', value: v.falseRejection, tone: 'bg-amber-500', desc: 'Legitimate submissions wrongly rejected' },
  ]
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded-lg bg-violet-500/10 p-3 ring-1 ring-violet-500/20">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-violet-600 dark:text-violet-400" />
          <span className="text-sm font-medium text-violet-700 dark:text-violet-300">Success Rate</span>
        </div>
        <span className="text-2xl font-bold text-violet-700 dark:text-violet-300">{v.successRate}%</span>
      </div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${r.tone}`} />
              <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{r.label}</span>
            </div>
            <p className="ml-[18px] text-[10px] text-slate-400">{r.desc}</p>
          </div>
          <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">{r.value}</span>
        </div>
      ))}
    </div>
  )
}