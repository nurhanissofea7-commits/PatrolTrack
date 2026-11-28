'use client'
import * as React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard, EmptyState, LoadingState } from '../shared'
import { GuardAvatar } from '../guard-avatar'
import { PriorityBadge } from '../status-badges'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { CalendarClock, Plus, ChevronRight, Search, X, LayoutGrid, Activity, Clock, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { safeFormat as format, toDate } from '@/lib/dates'
import { format as rawFormat } from 'date-fns'
import { toast } from 'sonner'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import type { Schedule, Checkpoint, Verification } from '@/lib/types'

type StatusTab = 'all' | 'IN_PROGRESS' | 'SCHEDULED' | 'COMPLETED' | 'MISSED'

const STATUS_TABS: { id: StatusTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'all', label: 'All Patrols', icon: LayoutGrid },
  { id: 'IN_PROGRESS', label: 'In Progress', icon: Activity },
  { id: 'SCHEDULED', label: 'Upcoming', icon: Clock },
  { id: 'COMPLETED', label: 'Completed', icon: CheckCircle2 },
  { id: 'MISSED', label: 'Missed', icon: AlertTriangle },
]

export function SchedulesView({ initialFilter }: { initialFilter?: StatusTab }) {
  const [open, setOpen] = React.useState(false)
  const [selectedPatrolId, setSelectedPatrolId] = React.useState<string | null>(null)
  // Auto-refresh: 15 second default
  const autoRefresh = useAutoRefresh('schedules', 15000, ['schedules'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false
  const { data, isLoading } = useQuery({ queryKey: ['schedules'], queryFn: api.schedules, refetchInterval: refreshInterval })
  const schedules = data?.schedules ?? []

  // Filter state
  const [statusTab, setStatusTab] = React.useState<StatusTab>(initialFilter ?? 'all')
  const [search, setSearch] = React.useState('')
  const [dateFilter, setDateFilter] = React.useState<string>('all')
  const [priorityFilter, setPriorityFilter] = React.useState<string>('all')

  // Sync with initialFilter prop (for dashboard navigation)
  React.useEffect(() => {
    if (initialFilter) setStatusTab(initialFilter)
  }, [initialFilter])

  // Calculate dynamic counts
  const counts = React.useMemo(() => ({
    all: schedules.length,
    IN_PROGRESS: schedules.filter(s => s.status === 'IN_PROGRESS').length,
    SCHEDULED: schedules.filter(s => s.status === 'SCHEDULED').length,
    COMPLETED: schedules.filter(s => s.status === 'COMPLETED').length,
    MISSED: schedules.filter(s => s.status === 'MISSED').length,
  }), [schedules])

  // Apply filters
  const filteredSchedules = React.useMemo(() => {
    let result = schedules

    // Status filter
    if (statusTab !== 'all') {
      result = result.filter(s => s.status === statusTab)
    }

    // Search filter
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(s =>
        s.name?.toLowerCase().includes(q) ||
        s.guardName?.toLowerCase().includes(q) ||
        s.routeName?.toLowerCase().includes(q) ||
        s.checkpoints?.some(c => c.name?.toLowerCase().includes(q) || c.code?.toLowerCase().includes(q))
      )
    }

    // Date filter
    if (dateFilter !== 'all') {
      const now = new Date()
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
      const tomorrow = new Date(today.getTime() + 86400000)
      const weekEnd = new Date(today.getTime() + 7 * 86400000)

      result = result.filter(s => {
        const sDate = toDate(s.startTime)
        if (!sDate) return false
        const sDay = new Date(sDate.getFullYear(), sDate.getMonth(), sDate.getDate())
        if (dateFilter === 'today') return sDay.getTime() === today.getTime()
        if (dateFilter === 'tomorrow') return sDay.getTime() === tomorrow.getTime()
        if (dateFilter === 'week') return sDate >= today && sDate <= weekEnd
        return true
      })
    }

    // Priority filter
    if (priorityFilter !== 'all') {
      result = result.filter(s => s.priority === priorityFilter)
    }

    return result
  }, [schedules, statusTab, search, dateFilter, priorityFilter])

  const hasActiveFilters = search.trim() || dateFilter !== 'all' || priorityFilter !== 'all'

  const clearFilters = () => {
    setSearch('')
    setDateFilter('all')
    setPriorityFilter('all')
  }

  return (
    <div className="space-y-4 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Patrol Schedules</h2>
          <p className="text-sm text-muted-foreground">Create, assign and monitor patrol schedules.</p>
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
          <Button onClick={() => setOpen(true)} className="bg-violet-600 hover:bg-violet-700">
            <Plus className="mr-1.5 h-4 w-4" /> New Schedule
          </Button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SummaryCard icon={LayoutGrid} label="Total" value={counts.all} tone="slate" onClick={() => setStatusTab('all')} active={statusTab === 'all'} />
        <SummaryCard icon={Activity} label="In Progress" value={counts.IN_PROGRESS} tone="violet" onClick={() => setStatusTab('IN_PROGRESS')} active={statusTab === 'IN_PROGRESS'} />
        <SummaryCard icon={Clock} label="Upcoming" value={counts.SCHEDULED} tone="sky" onClick={() => setStatusTab('SCHEDULED')} active={statusTab === 'SCHEDULED'} />
        <SummaryCard icon={CheckCircle2} label="Completed" value={counts.COMPLETED} tone="emerald" onClick={() => setStatusTab('COMPLETED')} active={statusTab === 'COMPLETED'} />
      </div>

      {/* Status filter tabs */}
      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map((t) => {
          const isActive = statusTab === t.id
          const Icon = t.icon
          return (
            <button
              key={t.id}
              onClick={() => setStatusTab(t.id)}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all',
                isActive
                  ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-1 ring-violet-500/30'
                  : 'glass border border-white/10 bg-white/5 text-muted-foreground hover:text-foreground hover:border-violet-500/30'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
              <span className="ml-0.5 rounded-full bg-white/10 px-1 text-[9px]">{counts[t.id]}</span>
            </button>
          )
        })}
      </div>

      {/* Search + Additional filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by patrol, guard, route or checkpoint..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={dateFilter} onValueChange={setDateFilter}>
          <SelectTrigger className="w-[130px]">
            <SelectValue placeholder="Date" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Dates</SelectItem>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="tomorrow">Tomorrow</SelectItem>
            <SelectItem value="week">This Week</SelectItem>
          </SelectContent>
        </Select>
        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger className="w-[130px]">
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Priorities</SelectItem>
            <SelectItem value="LOW">Low</SelectItem>
            <SelectItem value="NORMAL">Normal</SelectItem>
            <SelectItem value="HIGH">High</SelectItem>
            <SelectItem value="CRITICAL">Critical</SelectItem>
          </SelectContent>
        </Select>
        {hasActiveFilters && (
          <Button variant="outline" size="sm" onClick={clearFilters}>
            <X className="mr-1 h-3.5 w-3.5" /> Clear
          </Button>
        )}
      </div>

      {/* Schedule list */}
      {isLoading ? (
        <LoadingState rows={5} />
      ) : filteredSchedules.length === 0 ? (
        <SectionCard>
          <EmptyState
            icon={CalendarClock}
            title={
              search ? 'No schedules match your search' :
              statusTab === 'IN_PROGRESS' ? 'No patrols are currently in progress.' :
              statusTab === 'SCHEDULED' ? 'No upcoming patrol schedules found.' :
              statusTab === 'COMPLETED' ? 'No completed patrols found.' :
              statusTab === 'MISSED' ? 'No missed patrols found.' :
              'No schedules yet'
            }
            description={search ? 'Try a different search term or clear filters.' : 'Create a new schedule to get started.'}
          />
        </SectionCard>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {filteredSchedules.map((s) => (
            <ScheduleCard
              key={s.id}
              schedule={s}
              onClick={() => s.lastSessionId && setSelectedPatrolId(s.lastSessionId)}
            />
          ))}
        </div>
      )}

      {/* Patrol detail dialog for in-progress schedules */}
      {selectedPatrolId && (
        <PatrolDetailDialog patrolId={selectedPatrolId} onClose={() => setSelectedPatrolId(null)} />
      )}

      <CreateScheduleDialog open={open} onOpenChange={setOpen} />
    </div>
  )
}

// ─── Summary Card ────────────────────────────────────────────────────────────
function SummaryCard({ icon: Icon, label, value, tone, onClick, active }: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: number
  tone: string
  onClick: () => void
  active: boolean
}) {
  const toneClass = tone === 'violet' ? 'text-violet-500' : tone === 'sky' ? 'text-sky-500' : tone === 'emerald' ? 'text-emerald-500' : 'text-slate-400'
  return (
    <button
      onClick={onClick}
      className={cn(
        'glass flex items-center gap-3 rounded-xl border p-3 transition-all',
        active ? 'border-violet-500/30 ring-1 ring-violet-500/20' : 'border-white/10 bg-white/5 hover:border-violet-500/20'
      )}
    >
      <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg bg-white/5', toneClass)}>
        <Icon className="h-4 w-4" />
      </div>
      <div className="text-left">
        <p className="text-xl font-bold text-foreground">{value}</p>
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      </div>
    </button>
  )
}

function ScheduleCard({ schedule, onClick }: { schedule: Schedule; onClick?: () => void }) {
  const statusMap: Record<string, string> = {
    SCHEDULED: 'border-sky-500/30 bg-sky-500/5 text-sky-700 dark:text-sky-300',
    IN_PROGRESS: 'border-violet-500/30 bg-violet-500/5 text-violet-700 dark:text-violet-300',
    COMPLETED: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300',
    CANCELLED: 'border-rose-500/30 bg-rose-500/5 text-rose-700 dark:text-rose-300',
    MISSED: 'border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-300',
  }
  const start = toDate(schedule.startTime)
  const end = toDate(schedule.endTime)
  const isInProgress = schedule.status === 'IN_PROGRESS'
  return (
    <div
      onClick={isInProgress && onClick ? onClick : undefined}
      className={cn(
        'glass flex flex-col rounded-xl border border-white/10 bg-white/5 p-4',
        isInProgress && onClick ? 'cursor-pointer transition-all hover:border-violet-500/30 hover:shadow-md hover:shadow-violet-500/5' : ''
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-foreground">{schedule.name}</p>
          <p className="text-xs text-muted-foreground">{schedule.routeName} · {schedule.checkpointCount} checkpoints</p>
        </div>
        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusMap[schedule.status] ?? statusMap.SCHEDULED}`}>{schedule.status.replace(/_/g, ' ')}</span>
      </div>

      <div className="mt-3 flex items-center gap-2">
        {schedule.guardName ? (
          <>
            <GuardAvatar name={schedule.guardName} color={schedule.guardColor ?? 'violet'} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{schedule.guardName}</p>
              <p className="text-[11px] text-muted-foreground/70">Assigned guard</p>
            </div>
          </>
        ) : (
          <Badge variant="outline" className="border-amber-500/30 text-amber-700">Unassigned</Badge>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="glass rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Date</p>
          <p className="font-medium text-foreground">{start ? format(start, 'dd MMM yyyy') : '—'}</p>
        </div>
        <div className="glass rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Time</p>
          <p className="font-medium text-foreground">{start && end ? `${format(start, 'HH:mm')} → ${format(end, 'HH:mm')}` : '—'}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <PriorityBadge priority={schedule.priority} />
        <Badge variant="outline" className="text-[10px]">{schedule.frequency.replace(/_/g, ' ')}</Badge>
      </div>

      {schedule.instructions && (
        <p className="mt-3 line-clamp-2 rounded-md bg-amber-500/5 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200">
          📋 {schedule.instructions}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-1">
        {schedule.checkpoints.slice(0, 6).map((c) => (
          <span key={c.id} className="glass rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">{c.code}</span>
        ))}
        {schedule.checkpoints.length > 6 && <span className="glass rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">+{schedule.checkpoints.length - 6}</span>}
      </div>
    </div>
  )
}

// ─── Patrol Detail Dialog (for in-progress schedules) ───────────────────────
function PatrolDetailDialog({ patrolId, onClose }: {
  patrolId: string
  onClose: () => void
}) {
  const { data, isLoading } = useQuery({ queryKey: ['patrol', patrolId], queryFn: () => api.patrol(patrolId) })
  const session = data?.session
  const checkpoints = (session?.checkpoints ?? []) as (Checkpoint & { verification: Verification | null })[]
  const progress = session?.totalCheckpoints ? Math.round((session.completedCount / session.totalCheckpoints) * 100) : 0

  // Health badge
  const health = session ? (
    session.missedCount > 0 ? { label: 'Delayed', badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 ring-rose-500/25' } :
    (session.lateCount > 0 || session.suspiciousFlags > 0) ? { label: 'At Risk', badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-amber-500/25' } :
    { label: 'On Track', badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 ring-emerald-500/25' }
  ) : null

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {session?.routeName ?? 'Patrol'}
            {health && (
              <span className={cn('glass inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1', health.badge)}>
                <span className={cn('h-1.5 w-1.5 rounded-full', health.label === 'On Track' ? 'bg-emerald-500' : health.label === 'At Risk' ? 'bg-amber-500' : 'bg-rose-500')} />
                {health.label}
              </span>
            )}
          </DialogTitle>
          <DialogDescription>
            {session ? `${session.guardName} · started ${format(session.startedAt, 'dd MMM yyyy, HH:mm')}` : 'Loading...'}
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

            {/* Progress bar */}
            <div className="glass rounded-lg border border-white/10 bg-white/5 p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Checkpoint Progress</span>
                <span className="font-medium text-foreground">{progress}%</span>
              </div>
              <Progress value={progress} className="h-2" />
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
                  <p className="font-medium text-foreground">{format(session.startedAt, 'dd MMM, HH:mm')}</p>
                </div>
                {session.durationMin && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Duration</p>
                    <p className="font-medium text-foreground">{session.durationMin} min</p>
                  </div>
                )}
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Status</p>
                  <span className="rounded-full border border-violet-500/30 bg-violet-500/5 px-2 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">{session.status.replace(/_/g, ' ')}</span>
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
                            <p className="text-[10px] text-muted-foreground/70">
                              {v.capturedAt ? format(v.capturedAt, 'HH:mm:ss') : '—'} ·
                              {' '}{v.distanceToCheckpoint >= 0 ? `${Math.round(v.distanceToCheckpoint)}m` : 'no GPS'} ·
                              {' '}{v.timingStatus.replace(/_/g, ' ')}
                            </p>
                          ) : (
                            <p className="text-[10px] text-muted-foreground/70">Pending</p>
                          )}
                        </div>
                        {v?.status && (
                          <span className={cn(
                            'rounded-md px-1.5 py-0.5 text-[9px] font-semibold',
                            v.status === 'VERIFIED' ? 'bg-violet-500/15 text-violet-600' :
                            v.status === 'FLAGGED' ? 'bg-amber-500/15 text-amber-600' :
                            v.status === 'MISSED' ? 'bg-rose-500/15 text-rose-600' :
                            'bg-slate-500/15 text-muted-foreground'
                          )}>{v.status}</span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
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

function CreateScheduleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient()
  const { data: routesData } = useQuery({ queryKey: ['routes'], queryFn: api.routes })
  const { data: guardsData } = useQuery({ queryKey: ['guards'], queryFn: api.guards })

  const [form, setForm] = React.useState({
    name: '', routeId: '', guardId: '', date: '', startTime: '', endTime: '',
    priority: 'NORMAL', instructions: '',
  })

  const mutation = useMutation({
    mutationFn: () => {
      const dateStr = form.date || rawFormat(new Date(), 'yyyy-MM-dd')
      return api.createSchedule({
        name: form.name || `Patrol — ${routesData?.routes.find((r) => r.id === form.routeId)?.name ?? 'Route'}`,
        routeId: form.routeId,
        guardId: form.guardId || undefined,
        date: new Date(dateStr),
        startTime: new Date(`${dateStr}T${form.startTime || '22:00'}`),
        endTime: new Date(`${dateStr}T${form.endTime || '23:00'}`),
        priority: form.priority,
        instructions: form.instructions || undefined,
      } as any)
    },
    onSuccess: () => {
      toast.success('Schedule created')
      qc.invalidateQueries({ queryKey: ['schedules'] })
      onOpenChange(false)
      setForm({ name: '', routeId: '', guardId: '', date: '', startTime: '', endTime: '', priority: 'NORMAL', instructions: '' })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Create Patrol Schedule</DialogTitle>
          <DialogDescription>Assign a guard to a route with a date and time window.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Schedule Name</Label>
            <Select value={form.name} onValueChange={(v) => setForm({ ...form, name: v })}>
              <SelectTrigger><SelectValue placeholder="Select schedule name" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Night Patrol – Block A">Night Patrol – Block A</SelectItem>
                <SelectItem value="Night Patrol – Block B">Night Patrol – Block B</SelectItem>
                <SelectItem value="Night Patrol – Perimeter">Night Patrol – Perimeter</SelectItem>
                <SelectItem value="Day Patrol – Block A">Day Patrol – Block A</SelectItem>
                <SelectItem value="Day Patrol – Block B">Day Patrol – Block B</SelectItem>
                <SelectItem value="Day Patrol – Perimeter">Day Patrol – Perimeter</SelectItem>
                <SelectItem value="Morning Sweep – Building A">Morning Sweep – Building A</SelectItem>
                <SelectItem value="Morning Sweep – Building B">Morning Sweep – Building B</SelectItem>
                <SelectItem value="Evening Patrol – Perimeter">Evening Patrol – Perimeter</SelectItem>
                <SelectItem value="Weekend Patrol – All Areas">Weekend Patrol – All Areas</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Patrol Route</Label>
              <Select value={form.routeId} onValueChange={(v) => setForm({ ...form, routeId: v })}>
                <SelectTrigger><SelectValue placeholder="Select route" /></SelectTrigger>
                <SelectContent>
                  {routesData?.routes.map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.name} ({r.checkpointCount} CPs)</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Assign Guard</Label>
              <Select value={form.guardId} onValueChange={(v) => setForm({ ...form, guardId: v })}>
                <SelectTrigger><SelectValue placeholder="Optional" /></SelectTrigger>
                <SelectContent>
                  {guardsData?.guards.map((g) => (
                    <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Start</Label>
              <Input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>End</Label>
              <Input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Priority</Label>
            <Select value={form.priority} onValueChange={(v) => setForm({ ...form, priority: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="LOW">Low</SelectItem>
                <SelectItem value="NORMAL">Normal</SelectItem>
                <SelectItem value="HIGH">High</SelectItem>
                <SelectItem value="CRITICAL">Critical</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Special Instructions</Label>
            <Textarea value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} rows={3} placeholder="Notes for the guard..." />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => mutation.mutate()} disabled={!form.routeId || mutation.isPending} className="bg-violet-600 hover:bg-violet-700">
            {mutation.isPending ? 'Creating...' : 'Create Schedule'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}