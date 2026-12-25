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
import { CalendarClock, Plus, ChevronRight, Search, X, LayoutGrid, Activity, Clock, CheckCircle2, AlertTriangle, XCircle, MapPinned, LayoutList, ArrowUpDown, MoreVertical, User, Pencil, Trash2, FileText } from 'lucide-react'
import { cn } from '@/lib/utils'
import { safeFormat as format, toDate } from '@/lib/dates'
import { format as rawFormat } from 'date-fns'
import { toast } from 'sonner'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
  const [viewMode, setViewMode] = React.useState<'grid' | 'list'>('grid')
  const [sortBy, setSortBy] = React.useState<string>('date-earliest')
  const [guardFilter, setGuardFilter] = React.useState<string>('all')
  const [editSchedule, setEditSchedule] = React.useState<Schedule | null>(null)
  const [deleteSchedule, setDeleteSchedule] = React.useState<Schedule | null>(null)
  const qc = useQueryClient()
  // Auto-refresh: 15 second default
  const autoRefresh = useAutoRefresh('schedules', 15000, ['schedules'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false
  const { data, isLoading } = useQuery({ queryKey: ['schedules'], queryFn: api.schedules, refetchInterval: refreshInterval })
  const schedules = data?.schedules ?? []
  const { data: guardsData } = useQuery({ queryKey: ['guards'], queryFn: api.guards })
  const guards = guardsData?.guards ?? []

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

  // Apply filters + sorting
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

    // Guard filter
    if (guardFilter !== 'all') {
      if (guardFilter === 'unassigned') {
        result = result.filter(s => !s.guardId)
      } else {
        result = result.filter(s => s.guardId === guardFilter)
      }
    }

    // Sorting
    result = [...result]
    const priorityOrder: Record<string, number> = { CRITICAL: 0, HIGH: 1, NORMAL: 2, LOW: 3 }
    switch (sortBy) {
      case 'date-earliest':
        result.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
        break
      case 'date-latest':
        result.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
        break
      case 'priority-high':
        result.sort((a, b) => (priorityOrder[a.priority] ?? 9) - (priorityOrder[b.priority] ?? 9))
        break
      case 'priority-low':
        result.sort((a, b) => (priorityOrder[b.priority] ?? 9) - (priorityOrder[a.priority] ?? 9))
        break
      case 'name-az':
        result.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
        break
      case 'guard-az':
        result.sort((a, b) => (a.guardName ?? 'zzz').localeCompare(b.guardName ?? 'zzz'))
        break
    }

    return result
  }, [schedules, statusTab, search, dateFilter, priorityFilter, guardFilter, sortBy])

  const hasActiveFilters = search.trim() || dateFilter !== 'all' || priorityFilter !== 'all' || guardFilter !== 'all'

  const clearFilters = () => {
    setSearch('')
    setDateFilter('all')
    setPriorityFilter('all')
    setGuardFilter('all')
  }

  // Cancel schedule mutation
  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.updateSchedule(id, { status: 'CANCELLED' }),
    onSuccess: () => {
      toast.success('Schedule cancelled')
      qc.invalidateQueries({ queryKey: ['schedules'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // Delete schedule mutation
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteSchedule(id),
    onSuccess: () => {
      toast.success('Schedule deleted')
      setDeleteSchedule(null)
      qc.invalidateQueries({ queryKey: ['schedules'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <div className="space-y-4 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Patrol Schedules</h2>
          <p className="text-sm text-muted-foreground">Create, assign and monitor patrol schedules.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => setOpen(true)} className="bg-violet-600 hover:bg-violet-700">
            <Plus className="mr-1.5 h-4 w-4" /> New Schedule
          </Button>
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

      {/* Search + Filters toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search schedules, guards, routes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 glass"
          />
        </div>
        <Select value={dateFilter} onValueChange={setDateFilter}>
          <SelectTrigger className="w-[120px] glass"><SelectValue placeholder="Date" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Dates</SelectItem>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="tomorrow">Tomorrow</SelectItem>
            <SelectItem value="week">This Week</SelectItem>
          </SelectContent>
        </Select>
        <Select value={guardFilter} onValueChange={setGuardFilter}>
          <SelectTrigger className="w-[130px] glass"><SelectValue placeholder="Guard" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Guards</SelectItem>
            <SelectItem value="unassigned">Unassigned</SelectItem>
            {guards.map((g) => (
              <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger className="w-[120px] glass"><SelectValue placeholder="Priority" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Priorities</SelectItem>
            <SelectItem value="LOW">Low</SelectItem>
            <SelectItem value="NORMAL">Normal</SelectItem>
            <SelectItem value="HIGH">High</SelectItem>
            <SelectItem value="CRITICAL">Critical</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sortBy} onValueChange={setSortBy}>
          <SelectTrigger className="w-[130px] glass"><ArrowUpDown className="mr-1 h-3 w-3" /><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="date-earliest">Date: Earliest</SelectItem>
            <SelectItem value="date-latest">Date: Latest</SelectItem>
            <SelectItem value="priority-high">Priority: High</SelectItem>
            <SelectItem value="priority-low">Priority: Low</SelectItem>
            <SelectItem value="name-az">Name: A-Z</SelectItem>
            <SelectItem value="guard-az">Guard: A-Z</SelectItem>
          </SelectContent>
        </Select>
        {hasActiveFilters && (
          <Button variant="outline" size="sm" onClick={clearFilters}>
            <X className="mr-1 h-3.5 w-3.5" /> Clear
          </Button>
        )}
        {/* View toggle */}
        <div className="flex shrink-0 rounded-lg border border-white/10 bg-white/5">
          <button
            onClick={() => setViewMode('grid')}
            className={cn('flex h-8 w-8 items-center justify-center rounded-l-lg transition-colors', viewMode === 'grid' ? 'bg-violet-500/20 text-violet-500' : 'text-muted-foreground hover:text-foreground')}
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            onClick={() => setViewMode('list')}
            className={cn('flex h-8 w-8 items-center justify-center rounded-r-lg transition-colors', viewMode === 'list' ? 'bg-violet-500/20 text-violet-500' : 'text-muted-foreground hover:text-foreground')}
          >
            <LayoutList className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Schedule list */}
      {isLoading ? (
        <LoadingState rows={5} />
      ) : filteredSchedules.length === 0 ? (
        <SectionCard>
          <EmptyState
            icon={CalendarClock}
            title={hasActiveFilters ? 'No schedules match your filters' : schedules.length === 0 ? 'No patrol schedules created yet' : 'No schedules found'}
            description={hasActiveFilters ? 'Try adjusting your filters or search keywords.' : 'Create a new schedule to get started.'}
          />
          {hasActiveFilters && (
            <div className="mt-3 flex justify-center">
              <Button variant="outline" size="sm" onClick={clearFilters}>
                <X className="mr-1 h-3.5 w-3.5" /> Clear All Filters
              </Button>
            </div>
          )}
        </SectionCard>
      ) : viewMode === 'grid' ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {filteredSchedules.map((s) => (
            <ScheduleCard
              key={s.id}
              schedule={s}
              onClick={() => s.lastSessionId && setSelectedPatrolId(s.lastSessionId)}
              onEdit={() => setEditSchedule(s)}
              onDelete={() => setDeleteSchedule(s)}
              onCancel={() => cancelMutation.mutate(s.id)}
            />
          ))}
        </div>
      ) : (
        <ScheduleListView schedules={filteredSchedules} onSelectPatrol={(id) => setSelectedPatrolId(id)} />
      )}

      {/* Patrol detail dialog for in-progress schedules */}
      {selectedPatrolId && (
        <PatrolDetailDialog patrolId={selectedPatrolId} onClose={() => setSelectedPatrolId(null)} />
      )}

      {/* Edit schedule dialog */}
      {editSchedule && (
        <EditScheduleDialog
          schedule={editSchedule}
          onClose={() => setEditSchedule(null)}
        />
      )}

      {/* Delete confirmation */}
      {deleteSchedule && (
        <Dialog open onOpenChange={() => setDeleteSchedule(null)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-rose-600">
                <Trash2 className="h-5 w-5" /> Delete Schedule?
              </DialogTitle>
              <DialogDescription>
                Are you sure you want to permanently delete "{deleteSchedule.name}"? This action cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleteSchedule(null)}>Cancel</Button>
              <Button
                onClick={() => deleteMutation.mutate(deleteSchedule.id)}
                disabled={deleteMutation.isPending}
                className="bg-rose-600 hover:bg-rose-700"
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Delete Permanently'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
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

function ScheduleCard({ schedule, onClick, onEdit, onDelete, onCancel }: {
  schedule: Schedule
  onClick?: () => void
  onEdit?: () => void
  onDelete?: () => void
  onCancel?: () => void
}) {
  // Status config with left-edge accent colors
  const statusAccent: Record<string, string> = {
    SCHEDULED: 'bg-sky-500',
    IN_PROGRESS: 'bg-violet-500',
    COMPLETED: 'bg-emerald-500',
    CANCELLED: 'bg-slate-400',
    MISSED: 'bg-amber-500',
  }
  const statusBadge: Record<string, string> = {
    SCHEDULED: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
    IN_PROGRESS: 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
    COMPLETED: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    CANCELLED: 'bg-slate-500/15 text-slate-600 dark:text-slate-400',
    MISSED: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  }
  const start = toDate(schedule.startTime)
  const end = toDate(schedule.endTime)
  const isInProgress = schedule.status === 'IN_PROGRESS'
  const isCompleted = schedule.status === 'COMPLETED'
  const isMissed = schedule.status === 'MISSED'
  const isCancelled = schedule.status === 'CANCELLED'
  const canEdit = !isInProgress && !isCancelled
  const canCancel = schedule.status === 'SCHEDULED'
  const canDelete = !isInProgress

  return (
    <div
      onClick={isInProgress && onClick ? onClick : undefined}
      className={cn(
        'glass relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-white/5 p-4',
        isInProgress && onClick ? 'cursor-pointer transition-all hover:border-violet-500/30 hover:shadow-md hover:shadow-violet-500/5' : ''
      )}
    >
      {/* Left edge accent */}
      <div className={cn('absolute left-0 top-0 h-full w-1', statusAccent[schedule.status] ?? 'bg-slate-400')} />

      {/* Header: name + route + status + actions */}
      <div className="flex items-start justify-between gap-2 pl-1">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-foreground">{schedule.routeName}</p>
          <p className="truncate text-[11px] text-muted-foreground">{schedule.guardName ?? 'Unassigned'}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className={cn('rounded-full px-2 py-0.5 text-[9px] font-bold uppercase', statusBadge[schedule.status] ?? statusBadge.SCHEDULED)}>
            {schedule.status.replace(/_/g, ' ')}
          </span>
          {/* Action menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                onClick={(e) => e.stopPropagation()}
                className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/10 hover:text-foreground"
              >
                <MoreVertical className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
              {canEdit && onEdit && (
                <DropdownMenuItem onClick={onEdit}>
                  <Pencil className="mr-2 h-3.5 w-3.5" /> Edit Schedule
                </DropdownMenuItem>
              )}
              {canCancel && onCancel && (
                <DropdownMenuItem onClick={onCancel} className="text-amber-600 focus:text-amber-600">
                  <X className="mr-2 h-3.5 w-3.5" /> Cancel Schedule
                </DropdownMenuItem>
              )}
              {isInProgress && onClick && (
                <DropdownMenuItem onClick={onClick}>
                  <Activity className="mr-2 h-3.5 w-3.5" /> View Live Patrol
                </DropdownMenuItem>
              )}
              {isCompleted && onClick && schedule.lastSessionId && (
                <DropdownMenuItem onClick={onClick}>
                  <FileText className="mr-2 h-3.5 w-3.5" /> View Report
                </DropdownMenuItem>
              )}
              {canDelete && onDelete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onDelete} className="text-rose-600 focus:text-rose-600">
                    <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete Schedule
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Guard */}
      <div className="mt-3 flex items-center gap-2 pl-1">
        {schedule.guardName ? (
          <>
            <GuardAvatar name={schedule.guardName} color={schedule.guardColor ?? 'violet'} size="sm" />
            <span className="truncate text-xs font-medium text-foreground">{schedule.guardName}</span>
          </>
        ) : (
          <div className="flex items-center gap-1.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-500/10">
              <User className="h-3.5 w-3.5 text-amber-500" />
            </div>
            <span className="text-xs text-amber-600 dark:text-amber-400">Unassigned</span>
          </div>
        )}
      </div>

      {/* Date + Time compact row */}
      <div className="mt-2.5 flex items-center gap-3 pl-1 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1"><CalendarClock className="h-3 w-3" />{start ? format(start, 'dd MMM yyyy') : '—'}</span>
        <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{start && end ? `${format(start, 'HH:mm')}–${format(end, 'HH:mm')}` : '—'}</span>
      </div>

      {/* Progress (in-progress only) */}
      {isInProgress && (
        <div className="mt-2.5 pl-1">
          <div className="mb-1 flex items-center justify-between text-[10px]">
            <span className="text-muted-foreground">Checkpoint Progress</span>
            <span className="font-bold text-foreground">{Math.min(schedule.completedCount ?? 0, schedule.checkpointCount)} / {schedule.checkpointCount}</span>
          </div>
          <Progress value={schedule.checkpointCount ? Math.min(100, Math.round((schedule.completedCount ?? 0) / schedule.checkpointCount * 100)) : 0} className="h-1.5 [&>div]:bg-violet-500" />
        </div>
      )}

      {/* Completed info */}
      {isCompleted && (
        <p className="mt-2.5 pl-1 text-[10px] text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="mr-1 inline h-3 w-3" />{Math.min(schedule.completedCount ?? schedule.checkpointCount, schedule.checkpointCount)} / {schedule.checkpointCount} checkpoints completed
        </p>
      )}

      {/* Missed info */}
      {isMissed && (
        <p className="mt-2.5 pl-1 text-[10px] text-amber-600 dark:text-amber-400">
          <AlertTriangle className="mr-1 inline h-3 w-3" />Patrol was not started within the scheduled time.
        </p>
      )}

      {/* Footer: checkpoints + priority */}
      <div className="mt-2.5 flex items-center justify-between pl-1">
        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <MapPinned className="h-3 w-3" />{schedule.checkpointCount} checkpoints
        </span>
        <PriorityBadge priority={schedule.priority} />
      </div>

      {/* Instructions preview (1 line) */}
      {schedule.instructions && (
        <p className="mt-2 line-clamp-1 pl-1 text-[10px] text-muted-foreground/70">
          📋 {schedule.instructions}
        </p>
      )}
    </div>
  )
}

// ─── Schedule List View (table layout) ───────────────────────────────────────
function ScheduleListView({ schedules, onSelectPatrol }: {
  schedules: Schedule[]
  onSelectPatrol: (id: string) => void
}) {
  return (
    <SectionCard bodyClassName="p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="glass border-b border-white/10 bg-white/5">
              <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Schedule</th>
              <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 hidden md:table-cell">Guard</th>
              <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 hidden sm:table-cell">Date</th>
              <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Time</th>
              <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 hidden lg:table-cell">Progress</th>
              <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Priority</th>
              <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Status</th>
            </tr>
          </thead>
          <tbody>
            {schedules.map((s) => {
              const start = toDate(s.startTime)
              const end = toDate(s.endTime)
              return (
                <tr
                  key={s.id}
                  onClick={() => s.lastSessionId && onSelectPatrol(s.lastSessionId)}
                  className={cn(
                    'border-b border-white/5 transition-colors hover:bg-white/5',
                    s.lastSessionId && 'cursor-pointer'
                  )}
                >
                  <td className="px-3 py-2.5">
                    <p className="truncate text-xs font-semibold text-foreground">{s.name}</p>
                    <p className="truncate text-[10px] text-muted-foreground">{s.routeName}</p>
                  </td>
                  <td className="px-3 py-2.5 hidden md:table-cell">
                    {s.guardName ? (
                      <div className="flex items-center gap-1.5">
                        <GuardAvatar name={s.guardName} color={s.guardColor ?? 'violet'} size="sm" />
                        <span className="truncate text-xs text-foreground">{s.guardName}</span>
                      </div>
                    ) : (
                      <span className="text-xs text-amber-600 dark:text-amber-400">Unassigned</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground hidden sm:table-cell">{start ? format(start, 'dd MMM') : '—'}</td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground">{start && end ? `${format(start, 'HH:mm')}–${format(end, 'HH:mm')}` : '—'}</td>
                  <td className="px-3 py-2.5 hidden lg:table-cell">
                    {s.status === 'IN_PROGRESS' ? (
                      <span className="text-xs font-semibold text-foreground">{Math.min(s.completedCount ?? 0, s.checkpointCount)} / {s.checkpointCount}</span>
                    ) : s.status === 'COMPLETED' ? (
                      <span className="text-xs text-emerald-600 dark:text-emerald-400">{s.checkpointCount} / {s.checkpointCount}</span>
                    ) : (
                      <span className="text-xs text-muted-foreground/50">{s.checkpointCount} CPs</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5"><PriorityBadge priority={s.priority} /></td>
                  <td className="px-3 py-2.5">
                    <span className={cn(
                      'rounded-full px-2 py-0.5 text-[9px] font-bold uppercase',
                      s.status === 'IN_PROGRESS' ? 'bg-violet-500/15 text-violet-600 dark:text-violet-400' :
                      s.status === 'COMPLETED' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' :
                      s.status === 'SCHEDULED' ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400' :
                      s.status === 'MISSED' ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400' :
                      'bg-slate-500/15 text-slate-600 dark:text-slate-400'
                    )}>{s.status.replace(/_/g, ' ')}</span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </SectionCard>
  )
}

// ─── Edit Schedule Dialog ───────────────────────────────────────────────────
function EditScheduleDialog({ schedule, onClose }: {
  schedule: Schedule
  onClose: () => void
}) {
  const qc = useQueryClient()
  const { data: guardsData } = useQuery({ queryKey: ['guards'], queryFn: api.guards })
  const guards = guardsData?.guards ?? []

  const start = toDate(schedule.startTime)
  const end = toDate(schedule.endTime)
  const dateStr = start ? rawFormat(start, 'yyyy-MM-dd') : ''

  const [form, setForm] = React.useState({
    guardId: schedule.guardId ?? '',
    date: dateStr,
    startTime: start ? rawFormat(start, 'HH:mm') : '',
    endTime: end ? rawFormat(end, 'HH:mm') : '',
    priority: schedule.priority ?? 'NORMAL',
    instructions: schedule.instructions ?? '',
    status: schedule.status,
  })

  const mutation = useMutation({
    mutationFn: () => {
      const dateStr = form.date || rawFormat(new Date(), 'yyyy-MM-dd')
      const startTime = new Date(`${dateStr}T${form.startTime}`)
      let endTime = new Date(`${dateStr}T${form.endTime}`)
      if (endTime <= startTime) {
        endTime = new Date(endTime.getTime() + 24 * 60 * 60 * 1000)
      }
      return api.updateSchedule(schedule.id, {
        guardId: form.guardId || null,
        date: new Date(dateStr),
        startTime,
        endTime,
        priority: form.priority,
        instructions: form.instructions || null,
        status: form.status,
      })
    },
    onSuccess: () => {
      toast.success('Schedule updated')
      qc.invalidateQueries({ queryKey: ['schedules'] })
      onClose()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-5 w-5 text-violet-500" /> Edit Schedule
          </DialogTitle>
          <DialogDescription>{schedule.routeName} · {schedule.guardName ?? 'Unassigned'}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* Guard */}
          <div className="space-y-1.5">
            <Label>Assigned Guard</Label>
            <Select value={form.guardId || '__none__'} onValueChange={(v) => setForm({ ...form, guardId: v === '__none__' ? '' : v })}>
              <SelectTrigger className="glass"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Unassigned</SelectItem>
                {guards.map((g) => (
                  <SelectItem key={g.id} value={g.id}>{g.name} · {g.rank}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Date & Time */}
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1.5">
              <Label>Date</Label>
              <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="glass" />
            </div>
            <div className="space-y-1.5">
              <Label>Start</Label>
              <Input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} className="glass" />
            </div>
            <div className="space-y-1.5">
              <Label>End</Label>
              <Input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} className="glass" />
            </div>
          </div>

          {/* Priority */}
          <div className="space-y-1.5">
            <Label>Priority</Label>
            <div className="grid grid-cols-4 gap-1.5">
              {Object.entries(PRIORITY_CONFIG).map(([key, cfg]) => {
                const isSelected = form.priority === key
                return (
                  <button
                    key={key}
                    onClick={() => setForm({ ...form, priority: key })}
                    className={cn(
                      'rounded-lg border px-2 py-1.5 text-[10px] font-bold transition-all active:scale-95',
                      isSelected ? cn(cfg.border, cfg.bg, cfg.color) : 'border-white/10 bg-white/5 text-muted-foreground/70'
                    )}
                  >
                    {cfg.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Status */}
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
              <SelectTrigger className="glass"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="SCHEDULED">Scheduled</SelectItem>
                <SelectItem value="CANCELLED">Cancelled</SelectItem>
                <SelectItem value="MISSED">Missed</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Instructions */}
          <div className="space-y-1.5">
            <Label>Special Instructions</Label>
            <Textarea
              value={form.instructions}
              onChange={(e) => setForm({ ...form, instructions: e.target.value })}
              rows={2}
              placeholder="Add instructions for the guard..."
              className="glass"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
            className="bg-violet-600 hover:bg-violet-700"
          >
            {mutation.isPending ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
  const progress = session?.totalCheckpoints ? Math.min(100, Math.round((session.completedCount / session.totalCheckpoints) * 100)) : 0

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
              <DetailStat label="Progress" value={`${Math.min(session.completedCount, session.totalCheckpoints)}/${session.totalCheckpoints}`} />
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

// Priority config for the Create Schedule dialog
const PRIORITY_CONFIG: Record<string, { label: string; desc: string; color: string; bg: string; border: string }> = {
  LOW: { label: 'Low', desc: 'Routine patrol', color: 'text-sky-600 dark:text-sky-400', bg: 'bg-sky-500/10', border: 'border-sky-500' },
  NORMAL: { label: 'Normal', desc: 'Standard patrol', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10', border: 'border-violet-500' },
  HIGH: { label: 'High', desc: 'Extra attention', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500' },
  CRITICAL: { label: 'Critical', desc: 'Urgent patrol', color: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500/10', border: 'border-rose-500' },
}

const INSTRUCTION_SUGGESTIONS = [
  'Check all emergency exits.',
  'Pay extra attention to restricted areas.',
  'Inspect security equipment.',
  'Monitor loading bay activity.',
  'Report unauthorized access immediately.',
]

function CreateScheduleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient()
  const { data: routesData } = useQuery({ queryKey: ['routes'], queryFn: api.routes })
  const { data: guardsData } = useQuery({ queryKey: ['guards'], queryFn: api.guards })
  const { data: schedData } = useQuery({ queryKey: ['schedules'], queryFn: api.schedules })
  const allSchedules = schedData?.schedules ?? []
  const { data: namesData } = useQuery({ queryKey: ['schedule-names'], queryFn: api.scheduleNames })
  const scheduleNames = namesData?.names ?? []

  const [form, setForm] = React.useState({
    name: '', routeId: '', guardId: '', date: '', startTime: '', endTime: '',
    priority: 'NORMAL', instructions: '',
  })

  // Selected route details
  const selectedRoute = routesData?.routes.find((r) => r.id === form.routeId)
  const selectedGuard = guardsData?.guards.find((g) => g.id === form.guardId)

  // Duration calculation (supports overnight)
  const duration = React.useMemo(() => {
    if (!form.startTime || !form.endTime) return null
    const [sh, sm] = form.startTime.split(':').map(Number)
    const [eh, em] = form.endTime.split(':').map(Number)
    let startMin = sh * 60 + sm
    let endMin = eh * 60 + em
    const isOvernight = endMin <= startMin
    if (isOvernight) endMin += 24 * 60
    const diffMin = endMin - startMin
    if (diffMin <= 0) return null
    const hours = Math.floor(diffMin / 60)
    const mins = diffMin % 60
    return { hours, mins, isOvernight, text: `${hours} hour${hours !== 1 ? 's' : ''}${mins > 0 ? ` ${mins}m` : ''}` }
  }, [form.startTime, form.endTime])

  // Guard conflict detection
  const conflict = React.useMemo(() => {
    if (!form.guardId || !form.date || !form.startTime || !form.endTime) return null
    const proposedStart = new Date(`${form.date}T${form.startTime}`)
    let proposedEnd = new Date(`${form.date}T${form.endTime}`)
    if (proposedEnd <= proposedStart) {
      proposedEnd = new Date(proposedEnd.getTime() + 24 * 60 * 60 * 1000)
    }
    for (const s of allSchedules) {
      if (s.guardId !== form.guardId) continue
      if (s.status === 'CANCELLED' || s.status === 'COMPLETED') continue
      const sStart = new Date(s.startTime)
      const sEnd = new Date(s.endTime)
      if (proposedStart < sEnd && proposedEnd > sStart) {
        return s
      }
    }
    return null
  }, [form.guardId, form.date, form.startTime, form.endTime, allSchedules])

  // Form validation
  const validation = React.useMemo(() => {
    const errors: string[] = []
    if (!form.routeId) errors.push('Patrol route is required')
    if (!form.date) errors.push('Date is required')
    if (!form.startTime) errors.push('Start time is required')
    if (!form.endTime) errors.push('End time is required')
    if (form.startTime && form.endTime && !duration) errors.push('Invalid time range — duration must be greater than zero')
    if (conflict) errors.push('Guard has a conflicting schedule')
    return errors
  }, [form, duration, conflict])

  const canSubmit = validation.length === 0 && !mutation.isPending

  const mutation = useMutation({
    mutationFn: () => {
      const dateStr = form.date || rawFormat(new Date(), 'yyyy-MM-dd')
      const startTime = new Date(`${dateStr}T${form.startTime}`)
      let endTime = new Date(`${dateStr}T${form.endTime}`)
      // Handle overnight: if end <= start, patrol ends next day
      if (endTime <= startTime) {
        endTime = new Date(endTime.getTime() + 24 * 60 * 60 * 1000)
      }
      return api.createSchedule({
        name: form.name || `Patrol — ${selectedRoute?.name ?? 'Route'}`,
        routeId: form.routeId,
        guardId: form.guardId || undefined,
        date: new Date(dateStr),
        startTime,
        endTime,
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

  const addInstruction = (suggestion: string) => {
    setForm((prev) => ({
      ...prev,
      instructions: prev.instructions ? `${prev.instructions} ${suggestion}` : suggestion,
    }))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto">
        {/* Header */}
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-violet-500" /> Create Patrol Schedule
          </DialogTitle>
          <DialogDescription>Plan, assign and schedule a patrol shift.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Schedule Name field is hidden — auto-generated from route name */}

          {/* ─── Section B: Patrol Route ─────────────────────── */}
          <div className="space-y-1.5">
            <Label>Patrol Route <span className="text-rose-500">*</span></Label>
            <Select value={form.routeId} onValueChange={(v) => setForm({ ...form, routeId: v })}>
              <SelectTrigger className="glass"><SelectValue placeholder="Select route" /></SelectTrigger>
              <SelectContent>
                {routesData?.routes.map((r) => (
                  <SelectItem key={r.id} value={r.id}>{r.name} ({r.checkpointCount} CPs)</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Route summary card */}
            {selectedRoute && (
              <div className="glass rounded-xl border border-violet-500/20 bg-violet-500/5 p-3">
                <div className="flex items-center gap-2">
                  <MapPinned className="h-4 w-4 text-violet-500" />
                  <p className="text-sm font-bold text-foreground">{selectedRoute.name}</p>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">{selectedRoute.checkpointCount} checkpoints</p>
                {selectedRoute.checkpoints?.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {selectedRoute.checkpoints.slice(0, 6).map((cp: any) => (
                      <span key={cp.id} className="glass rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{cp.code}</span>
                    ))}
                    {selectedRoute.checkpoints.length > 6 && (
                      <span className="glass rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">+{selectedRoute.checkpoints.length - 6}</span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ─── Section C: Guard Assignment ─────────────────── */}
          <div className="space-y-1.5">
            <Label>Assign Guard <span className="text-muted-foreground/70">(optional)</span></Label>
            <Select value={form.guardId} onValueChange={(v) => setForm({ ...form, guardId: v })}>
              <SelectTrigger className="glass"><SelectValue placeholder="Select guard (or leave unassigned)" /></SelectTrigger>
              <SelectContent>
                {guardsData?.guards.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    <span className="flex items-center gap-2">
                      <span className={cn('h-1.5 w-1.5 rounded-full', g.status === 'ON_PATROL' ? 'bg-violet-500' : g.status === 'ON_DUTY' ? 'bg-sky-500' : 'bg-slate-300')} />
                      {g.name} · {g.rank}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* No guard assigned warning */}
            {!form.guardId && (
              <div className="glass rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2">
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">No guard assigned</p>
                <p className="text-[10px] text-muted-foreground">This schedule will remain unassigned until a guard is selected.</p>
              </div>
            )}

            {/* Guard available indicator */}
            {form.guardId && !conflict && form.date && form.startTime && form.endTime && (
              <div className="glass flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                <div>
                  <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">Guard is available</p>
                  <p className="text-[10px] text-muted-foreground">No conflicting patrol schedules detected.</p>
                </div>
              </div>
            )}

            {/* Guard conflict warning */}
            {conflict && (
              <div className="glass rounded-lg border border-rose-500/30 bg-rose-500/5 p-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  <div>
                    <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">Schedule Conflict Detected</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {selectedGuard?.name} is already assigned to another patrol during this time.
                    </p>
                    <div className="mt-1.5 rounded bg-rose-500/10 p-2">
                      <p className="text-[10px] font-medium text-foreground">{conflict.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {format(new Date(conflict.startTime), 'dd MMM yyyy')} · {format(new Date(conflict.startTime), 'HH:mm')} – {format(new Date(conflict.endTime), 'HH:mm')}
                      </p>
                    </div>
                    <p className="mt-1.5 text-[10px] text-muted-foreground">Select another guard or adjust the schedule time.</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ─── Section D: Date & Time ──────────────────────── */}
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label>Date <span className="text-rose-500">*</span></Label>
              <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="glass" />
            </div>
            <div className="space-y-1.5">
              <Label>Start <span className="text-rose-500">*</span></Label>
              <Input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} className="glass" />
            </div>
            <div className="space-y-1.5">
              <Label>End <span className="text-rose-500">*</span></Label>
              <Input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} className="glass" />
            </div>
          </div>

          {/* Duration display */}
          {duration && (
            <div className="glass flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2">
              <Clock className="h-4 w-4 text-violet-500" />
              <span className="text-xs font-semibold text-foreground">{duration.text} patrol</span>
              {duration.isOvernight && (
                <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-bold text-violet-600 dark:text-violet-400">Overnight</span>
              )}
              {duration.isOvernight && <span className="text-[10px] text-muted-foreground">Ends the following day</span>}
            </div>
          )}
          {form.startTime && form.endTime && !duration && (
            <p className="text-[10px] text-rose-600">Invalid time range — end time must be after start time</p>
          )}

          {/* ─── Section E: Priority ─────────────────────────── */}
          <div className="space-y-1.5">
            <Label>Priority</Label>
            <div className="grid grid-cols-4 gap-1.5">
              {Object.entries(PRIORITY_CONFIG).map(([key, cfg]) => {
                const isSelected = form.priority === key
                return (
                  <button
                    key={key}
                    onClick={() => setForm({ ...form, priority: key })}
                    className={cn(
                      'rounded-lg border px-2 py-2 text-[10px] font-bold transition-all active:scale-95',
                      isSelected ? cn(cfg.border, cfg.bg, cfg.color, 'ring-1') : 'border-white/10 bg-white/5 text-muted-foreground/70'
                    )}
                  >
                    {cfg.label}
                  </button>
                )
              })}
            </div>
            <p className={cn('rounded-lg px-2.5 py-1.5 text-[10px]', PRIORITY_CONFIG[form.priority].bg, PRIORITY_CONFIG[form.priority].color)}>
              {PRIORITY_CONFIG[form.priority].desc}
            </p>
          </div>

          {/* ─── Section F: Special Instructions ─────────────── */}
          <div className="space-y-1.5">
            <Label>Special Instructions</Label>
            <Textarea
              value={form.instructions}
              onChange={(e) => setForm({ ...form, instructions: e.target.value })}
              rows={3}
              placeholder="Add special instructions for the assigned guard..."
              className="glass"
            />
            {/* Suggestion chips */}
            <div className="flex flex-wrap gap-1.5">
              {INSTRUCTION_SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => addInstruction(s)}
                  className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-violet-500/30 hover:text-violet-500"
                >
                  + {s}
                </button>
              ))}
            </div>
          </div>

          {/* ─── Schedule Summary ────────────────────────────── */}
          {(form.routeId || form.guardId || form.date) && (
            <div className="glass rounded-xl border border-violet-500/20 bg-violet-500/5 p-3">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">Schedule Summary</p>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Route</span>
                  <span className="font-semibold text-foreground">{selectedRoute?.name ?? '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Checkpoints</span>
                  <span className="font-semibold text-foreground">{selectedRoute?.checkpointCount ?? '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Guard</span>
                  <span className="font-semibold text-foreground">{selectedGuard?.name ?? 'Unassigned'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Date</span>
                  <span className="font-semibold text-foreground">{form.date || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Time</span>
                  <span className="font-semibold text-foreground">{form.startTime && form.endTime ? `${form.startTime} – ${form.endTime}` : '—'}</span>
                </div>
                {duration && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Duration</span>
                    <span className="font-semibold text-foreground">{duration.text}{duration.isOvernight ? ' · Overnight' : ''}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Priority</span>
                  <span className={cn('font-semibold', PRIORITY_CONFIG[form.priority].color)}>{PRIORITY_CONFIG[form.priority].label}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Status</span>
                  <span className="font-semibold text-foreground">{form.guardId ? 'Assigned' : 'Unassigned'}</span>
                </div>
              </div>
            </div>
          )}

          {/* Validation messages */}
          {validation.length > 0 && form.routeId && (
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-2">
              {validation.map((err, i) => (
                <p key={i} className="text-[10px] text-amber-600 dark:text-amber-400">• {err}</p>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={!canSubmit}
            className="bg-violet-600 hover:bg-violet-700"
          >
            {mutation.isPending ? 'Creating...' : 'Create Schedule'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}