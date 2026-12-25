'use client'
import * as React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard, EmptyState, LoadingState, StatCard } from '../shared'
import { GuardAvatar } from '../guard-avatar'
import { SeverityBadge } from '../status-badges'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Users, Star, Phone, Mail, IdCard, Shield, Activity, CheckCircle2,
  AlertTriangle, Siren, Clock, X, MapPin, ChevronRight, Calendar, FileText,
  TrendingUp, Coffee, LogIn, LogOut, MoonStar, CalendarClock, Pencil, Trash2, Plus,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { safeFormat as format, safeDistanceToNow } from '@/lib/dates'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import { toast } from 'sonner'
import type { Guard, PatrolSession, Incident, WorkShift, AttendanceRecord } from '@/lib/types'

// ═══════════════════════════════════════════════════════════════════════════
// SECURITY GUARDS VIEW — now with Attendance & Duty Management.
// Three independent status categories per guard:
//   DUTY   (On Duty / Off Duty / On Break / On Leave / Emergency) — from attendance
//   PATROL (On Patrol / Completed / Not on Patrol)                 — from patrol sessions
//   ONLINE (Online / Offline)                                      — account presence
// Tabs: Guards | Attendance (history + filters + shift & leave management)
// ═══════════════════════════════════════════════════════════════════════════
export function GuardsView() {
  const [page, setPage] = React.useState<'guards' | 'attendance'>('guards')

  // Auto-refresh: 15 second default, invalidates guards + patrols (for on-patrol counts)
  const autoRefresh = useAutoRefresh('guards', 15000, ['guards', 'patrols', 'attendance'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false

  const { data, isLoading } = useQuery({ queryKey: ['guards'], queryFn: api.guards, refetchInterval: refreshInterval })
  const { data: patrolsData } = useQuery({ queryKey: ['patrols', 'active'], queryFn: () => api.patrols(undefined, 'ACTIVE'), refetchInterval: refreshInterval })
  // Attendance summary (duty counts come from Firestore attendance records)
  const { data: attData } = useQuery({ queryKey: ['attendance', 'summary'], queryFn: () => api.attendance({ date: 'today' }), refetchInterval: refreshInterval })
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const guards = data?.guards ?? []

  const summary = attData?.summary
  const onDuty = summary?.onDuty ?? guards.filter((g) => g.dutyStatus === 'ON_DUTY').length
  const onBreak = summary?.onBreak ?? guards.filter((g) => g.dutyStatus === 'ON_BREAK').length
  const offDuty = summary?.offDuty ?? guards.filter((g) => g.dutyStatus === 'OFF_DUTY' || g.dutyStatus === 'ON_LEAVE').length
  const activeGuardIds = new Set((patrolsData?.sessions ?? []).map((s) => s.guardId))
  const onPatrol = summary?.onPatrol ?? activeGuardIds.size

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Security Guards</h2>
          <p className="text-sm text-muted-foreground">Manage and monitor all security personnel.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Tabs value={page} onValueChange={(v) => setPage(v as 'guards' | 'attendance')}>
            <TabsList>
              <TabsTrigger value="guards" className="text-xs">Guards</TabsTrigger>
              <TabsTrigger value="attendance" className="text-xs">Attendance</TabsTrigger>
            </TabsList>
          </Tabs>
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

      {page === 'guards' ? (
        <>
          {/* Summary cards — duty counts come from actual attendance records */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <StatCard label="Total Guards" value={guards.length} icon={Users} tone="slate" />
            <StatCard label="On Duty" value={onDuty} icon={Activity} tone="sky" />
            <StatCard label="On Patrol" value={onPatrol} icon={Shield} tone="violet" />
            <StatCard label="On Break" value={onBreak} icon={Coffee} tone="amber" />
            <StatCard label="Off Duty" value={offDuty} icon={X} tone="rose" />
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
        </>
      ) : (
        <AttendanceTab />
      )}
    </div>
  )
}

// ─── Duty / patrol / presence badge configs (visually separate) ─────────────
const DUTY_BADGE: Record<string, { label: string; cls: string; dot: string }> = {
  ON_DUTY: { label: 'On Duty', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300', dot: 'bg-sky-500' },
  ON_BREAK: { label: 'On Break', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', dot: 'bg-amber-500' },
  ON_LEAVE: { label: 'On Leave', cls: 'bg-violet-500/15 text-violet-700 dark:text-violet-300', dot: 'bg-violet-500' },
  OFF_DUTY: { label: 'Off Duty', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-400', dot: 'bg-slate-400' },
  EMERGENCY: { label: 'Emergency', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300', dot: 'bg-rose-500' },
}
const PATROL_BADGE: Record<string, { label: string; cls: string }> = {
  ON_PATROL: { label: 'On Patrol', cls: 'bg-violet-500/15 text-violet-700 dark:text-violet-300' },
  COMPLETED: { label: 'Completed', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  NOT_ON_PATROL: { label: 'Not on Patrol', cls: 'bg-slate-500/10 text-slate-600 dark:text-slate-400' },
}

function GuardCard({ guard, onClick }: { guard: Guard; onClick: () => void }) {
  const duty = DUTY_BADGE[guard.dutyStatus ?? guard.status] ?? DUTY_BADGE.OFF_DUTY
  const patrol = PATROL_BADGE[guard.patrolStatus ?? 'NOT_ON_PATROL'] ?? PATROL_BADGE.NOT_ON_PATROL
  const attendance = guard.attendanceIndicator ?? 'NOT_CLOCKED_IN'

  return (
    <button onClick={onClick} className="group flex flex-col rounded-xl glass border border-white/10 bg-white/5 p-4 text-left transition-all hover:border-violet-500/40 hover:shadow-md hover:shadow-violet-500/10">
      <div className="flex items-center gap-3">
        <div className="relative">
          <GuardAvatar name={guard.name} color={guard.avatarColor} size="lg" />
          <span className={cn('absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white',
            guard.isOnline ? 'bg-emerald-500' : 'bg-slate-300')} title={guard.isOnline ? 'Online' : 'Offline'} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-foreground">{guard.name}</p>
          <p className="text-xs text-muted-foreground">{guard.rank} · {guard.employeeId}</p>
          {/* Duty + patrol: two SEPARATE badges (never merged into one) */}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase', duty.cls)}>
              <span className={cn('h-1.5 w-1.5 rounded-full', duty.dot)} />
              {duty.label}
            </span>
            <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase', patrol.cls)}>
              <MapPin className="h-2.5 w-2.5" />
              {patrol.label}
            </span>
          </div>
        </div>
      </div>
      <div className="mt-3 space-y-1.5 border-t border-slate-200 pt-3 dark:border-slate-800">
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">
            {guard.workShift ? `${guard.workShift.name} · ${guard.workShift.startTime}–${guard.workShift.endTime}` : `${guard.shift} shift`}
          </span>
          {guard.clockInAt && (
            <span className="flex items-center gap-1 font-medium text-foreground">
              <LogIn className="h-3 w-3 text-muted-foreground" /> {format(guard.clockInAt, 'HH:mm')}
            </span>
          )}
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Attendance</span>
          <span className={cn('rounded-full px-2 py-0.5 text-[9px] font-bold uppercase',
            attendance === 'PRESENT' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
            : attendance === 'LATE' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            : 'bg-slate-500/10 text-slate-600 dark:text-slate-400')}>
            {attendance === 'PRESENT' ? 'Present' : attendance === 'LATE' ? `Late ${guard.lateMinutes ?? 0}m` : 'Not Clocked In'}
          </span>
        </div>
      </div>
    </button>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// GUARD DETAIL DIALOG — adds Attendance Overview + Attendance History +
// working-shift assignment for supervisors.
// ═══════════════════════════════════════════════════════════════════════════
function GuardDetailDialog({ guardId, onClose }: { guardId: string; onClose: () => void }) {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({ queryKey: ['guard', guardId], queryFn: () => api.guard(guardId) })
  const guard = data?.guard
  const sessions = data?.sessions ?? []
  const incidents = data?.incidents ?? []
  const stats = data?.patrolStats
  const attendance = (data as any)?.attendance
  const attendanceHistory: AttendanceRecord[] = ((data as any)?.attendanceHistory ?? []).map((r: any) => ({ ...r, breaks: r.breaks ?? [] }))

  const [patrolFilter, setPatrolFilter] = React.useState<'all' | 'completed' | 'issues' | 'active' | 'missed'>('all')
  const [selectedPatrolId, setSelectedPatrolId] = React.useState<string | null>(null)

  // ── Shift assignment (supervisor/admin) ──
  const { data: shiftsData } = useQuery({ queryKey: ['shifts'], queryFn: api.shifts })
  const [shiftAssignOpen, setShiftAssignOpen] = React.useState(false)
  const [selectedShift, setSelectedShift] = React.useState<string>('__none__')
  const assignM = useMutation({
    mutationFn: (shiftId: string) => api.assignGuardShift(guardId, shiftId === '__none__' ? null : shiftId),
    onSuccess: () => {
      toast.success('Shift assignment updated')
      setShiftAssignOpen(false)
      qc.invalidateQueries({ queryKey: ['guard', guardId] })
      qc.invalidateQueries({ queryKey: ['guards'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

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

  const incidentMetrics = React.useMemo(() => {
    const open = incidents.filter((i) => i.status === 'OPEN' || i.status === 'INVESTIGATING').length
    const resolved = incidents.filter((i) => i.status === 'RESOLVED' || i.status === 'CLOSED').length
    return { total: incidents.length, open, resolved }
  }, [incidents])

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

  const duty = guard ? (DUTY_BADGE[guard.dutyStatus ?? guard.status] ?? DUTY_BADGE.OFF_DUTY) : DUTY_BADGE.OFF_DUTY
  const patrol = guard ? (PATROL_BADGE[guard.patrolStatus ?? 'NOT_ON_PATROL'] ?? PATROL_BADGE.NOT_ON_PATROL) : PATROL_BADGE.NOT_ON_PATROL

  const patrolFilterTabs = [
    { id: 'all', label: 'All', count: sessions.length },
    { id: 'completed', label: 'Completed', count: sessions.filter(s => s.status === 'COMPLETED').length },
    { id: 'issues', label: 'With Issues', count: sessions.filter(s => s.status === 'COMPLETED_WITH_ISSUES').length },
    { id: 'active', label: 'In Progress', count: sessions.filter(s => s.status === 'ACTIVE').length },
    { id: 'missed', label: 'Missed', count: sessions.filter(s => s.status === 'INCOMPLETE' || s.status === 'ABORTED').length },
  ] as const

  function fmtDur(mins: number | null | undefined): string {
    if (mins == null) return '—'
    const h = Math.floor(mins / 60)
    const m = Math.round(mins % 60)
    return h > 0 ? `${h}h ${m}m` : `${m}m`
  }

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
                  <span className={cn('absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-slate-950', guard.isOnline ? 'bg-emerald-500' : 'bg-slate-300')} title={guard.isOnline ? 'Online' : 'Offline'} />
                </div>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-slate-900 dark:text-white">{guard?.name ?? 'Loading...'}</h2>
                <p className="truncate text-xs text-muted-foreground">
                  {guard ? `${guard.rank} · ${guard.employeeId}` : 'Loading guard details...'}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider', duty.cls)}>
                    <span className={cn('h-1.5 w-1.5 rounded-full', duty.dot)} /> {duty.label}
                  </span>
                  <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider', patrol.cls)}>
                    <MapPin className="h-2.5 w-2.5" /> {patrol.label}
                  </span>
                </div>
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
                  {/* ─── B. Attendance Overview ─── */}
                  <section>
                    <SectionLabel icon={CalendarClock} label="Attendance Overview" />
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <InfoTile icon={LogIn} label="Clock In" value={attendance?.today?.clockInAt ? format(attendance.today.clockInAt, 'dd MMM · HH:mm') : 'Not clocked in'} />
                      <InfoTile icon={LogOut} label="Clock Out" value={attendance?.today?.clockOutAt ? format(attendance.today.clockOutAt, 'HH:mm') : attendance?.today?.open ? 'Open session' : '—'} />
                      <InfoTile icon={Clock} label="Worked Today" value={attendance?.today?.totalWorkingMinutes != null || attendance?.today?.open ? fmtDur(attendance.today.open
                        ? Math.max(0, Math.round((Date.now() - new Date(attendance.today.clockInAt).getTime()) / 60000) - (attendance.today.totalBreakMinutes ?? 0))
                        : attendance.today.totalWorkingMinutes) : '—'} />
                      <InfoTile icon={Coffee} label="Break Time" value={fmtDur(attendance?.today?.totalBreakMinutes ?? 0)} />
                      <InfoTile icon={MoonStar} label="Assigned Shift" value={attendance?.workShift ? `${attendance.workShift.name} (${attendance.workShift.startTime}–${attendance.workShift.endTime})` : 'Not assigned'} />
                      <InfoTile icon={CheckCircle2} label="Attendance" value={
                        attendance?.today
                          ? (attendance.today.attendanceStatus === 'LATE' ? `Late · ${attendance.today.lateMinutes} min` : 'Present')
                          : 'Not clocked in'
                      } />
                    </div>
                    {attendance?.activeLeave && (
                      <div className="mt-2 rounded-lg border border-violet-500/25 bg-violet-500/5 px-3 py-2 text-xs text-violet-700 dark:text-violet-300">
                        On approved leave {attendance.activeLeave.startDate} → {attendance.activeLeave.endDate}
                        {attendance.activeLeave.reason ? ` · ${attendance.activeLeave.reason}` : ''}
                      </div>
                    )}
                    <div className="mt-2 flex justify-end">
                      <Button variant="outline" size="sm" onClick={() => { setSelectedShift(guard.workShift?.id ?? '__none__'); setShiftAssignOpen(true) }}>
                        <CalendarClock className="mr-1.5 h-3.5 w-3.5" /> Assign Working Shift
                      </Button>
                    </div>
                  </section>

                  {/* ─── C. Patrol Performance Overview ─── */}
                  {stats && (
                    <section>
                      <SectionLabel icon={TrendingUp} label="Patrol Performance" />
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-2">
                        <PerfTile icon={Shield} label="Total Patrols" value={stats.total} tone="slate" />
                        <PerfTile icon={CheckCircle2} label="Completed" value={stats.completed} tone="emerald" />
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-2">
                        <PerfTile icon={Clock} label="Late" value={checkpointMetrics.late} tone="amber" />
                        <PerfTile icon={AlertTriangle} label="Flagged" value={checkpointMetrics.flagged} tone="rose" />
                      </div>
                    </section>
                  )}

                  {/* ─── D. Attendance History ─── */}
                  <section>
                    <SectionLabel icon={FileText} label="Attendance History" />
                    {attendanceHistory.length === 0 ? (
                      <p className="py-4 text-center text-sm text-muted-foreground">No attendance records yet.</p>
                    ) : (
                      <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                        {attendanceHistory.map((r) => (
                          <AttendanceRow key={r.id} rec={r} />
                        ))}
                      </div>
                    )}
                  </section>

                  {/* ─── E. Patrol History ─── */}
                  <section>
                    <SectionLabel icon={MapPin} label="Patrol History" />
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

                  {/* ─── F. Incident & Verification Summary ─── */}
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

      {/* ─── Patrol quick detail dialog (preserved from previous view) ─── */}
      {selectedPatrolId && (
        <PatrolQuickDetailDialog sessionId={selectedPatrolId} onClose={() => setSelectedPatrolId(null)} />
      )}

      {/* ─── Shift assignment dialog ─── */}
      {shiftAssignOpen && (
        <Dialog open onOpenChange={(o) => !o && setShiftAssignOpen(false)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CalendarClock className="h-5 w-5 text-violet-500" /> Assign Working Shift
              </DialogTitle>
              <DialogDescription>
                {guard?.name} · the shift determines expected clock-in time for late detection.
              </DialogDescription>
            </DialogHeader>
            <Select value={selectedShift} onValueChange={setSelectedShift}>
              <SelectTrigger className="glass"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">No shift assigned</SelectItem>
                {(shiftsData?.shifts ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} · {s.startTime}–{s.endTime}{s.days && s.days !== 'ALL' ? ` · ${s.days}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShiftAssignOpen(false)}>Cancel</Button>
              <Button onClick={() => assignM.mutate(selectedShift)} disabled={assignM.isPending} className="bg-violet-600 hover:bg-violet-700">
                {assignM.isPending ? 'Saving...' : 'Save Assignment'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

// ─── Attendance row (guard detail + attendance tab) ──────────────────────────
function AttendanceRow({ rec }: { rec: AttendanceRecord }) {
  const late = rec.lateMinutes > 0
  return (
    <div className={cn('glass rounded-lg border p-2.5', late ? 'border-amber-500/25' : 'border-white/10 bg-white/5')}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="text-xs font-bold text-foreground">{rec.guardName}</p>
            {rec.employeeId && <span className="font-mono text-[9px] text-muted-foreground">{rec.employeeId}</span>}
          </div>
          <p className="text-[10px] text-muted-foreground">
            {rec.attendanceDate} · {rec.shiftName}
            {rec.shiftStartTime && ` (${rec.shiftStartTime}–${rec.shiftEndTime ?? '—'})`}
          </p>
        </div>
        <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase',
          rec.clockOutAt == null ? (rec.openOverdue ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : 'bg-sky-500/15 text-sky-700 dark:text-sky-300')
          : late ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300')}>
          {rec.clockOutAt == null ? (rec.openOverdue ? 'Open · Overdue' : 'Open') : late ? `Late ${rec.lateMinutes}m` : 'Present'}
        </span>
      </div>
      <div className="mt-1.5 grid grid-cols-4 gap-2 text-center text-[10px]">
        <MiniVal label="In" value={format(rec.clockInAt, 'HH:mm')} />
        <MiniVal label="Out" value={rec.clockOutAt ? format(rec.clockOutAt, 'HH:mm') : '—'} />
        <MiniVal label="Worked" value={rec.totalWorkingMinutes != null ? `${rec.totalWorkingMinutes}m` : '—'} />
        <MiniVal label="Break" value={`${rec.totalBreakMinutes}m`} />
      </div>
      {rec.breaks.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {rec.breaks.map((b) => (
            <span key={b.id} className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[9px] text-amber-700 dark:text-amber-300">
              ☕ {format(b.breakStartAt, 'HH:mm')}–{b.breakEndAt ? format(b.breakEndAt, 'HH:mm') : 'now'}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function MiniVal({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-semibold text-foreground">{value}</p>
      <p className="uppercase tracking-wider text-muted-foreground/60">{label}</p>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// ATTENDANCE TAB — all-guards attendance history with filters, today's alerts,
// working shift definitions manager, and leave management.
// ═══════════════════════════════════════════════════════════════════════════
function AttendanceTab() {
  const qc = useQueryClient()
  const [search, setSearch] = React.useState('')
  const [dateFilter, setDateFilter] = React.useState('today')
  const [statusFilter, setStatusFilter] = React.useState('ALL')
  const [shiftFilter, setShiftFilter] = React.useState('all')
  const [guardFilter, setGuardFilter] = React.useState('all')

  const { data: guardsData } = useQuery({ queryKey: ['guards'], queryFn: api.guards })
  const { data: shiftsData } = useQuery({ queryKey: ['shifts'], queryFn: api.shifts })
  const { data: leavesData } = useQuery({ queryKey: ['leaves'], queryFn: () => api.leaves() })

  const { data: attData, isLoading } = useQuery({
    queryKey: ['attendance', 'list', dateFilter, statusFilter, shiftFilter, guardFilter, search],
    queryFn: () => api.attendance({
      date: dateFilter,
      attendanceStatus: statusFilter,
      shiftId: shiftFilter === 'all' ? undefined : shiftFilter,
      guardId: guardFilter === 'all' ? undefined : guardFilter,
      q: search || undefined,
    }),
    refetchInterval: 15000,
  })

  const records = attData?.records ?? []
  const summary = attData?.summary

  // ── Shift definition manager state ──
  const [shiftDialogOpen, setShiftDialogOpen] = React.useState(false)
  const [editingShift, setEditingShift] = React.useState<WorkShift | null>(null)

  // ── Leave management state ──
  const [leaveDialogOpen, setLeaveDialogOpen] = React.useState(false)

  const hasFilters = search.trim() || dateFilter !== 'today' || statusFilter !== 'ALL' || shiftFilter !== 'all' || guardFilter !== 'all'

  return (
    <div className="space-y-4">
      {/* ── Today's duty & attendance snapshot ── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="On Duty" value={summary?.onDuty ?? 0} icon={Activity} tone="sky" />
        <StatCard label="On Break" value={summary?.onBreak ?? 0} icon={Coffee} tone="amber" />
        <StatCard label="Late Today" value={summary?.lateToday ?? 0} icon={AlertTriangle} tone="rose" />
        <StatCard label="Not Clocked In" value={summary?.missingToday?.length ?? 0} icon={Users} tone="slate" />
      </div>

      {/* Alerts: shift ended but attendance still open / guards missing */}
      {(summary && (summary.openOverdue.length > 0 || summary.missingToday.length > 0)) && (
        <div className="space-y-1.5">
          {summary.openOverdue.map((o, i) => (
            <div key={`overdue-${i}`} className="flex items-center gap-2 rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span><strong>{o.guardName}</strong> — attendance still open after the {o.shiftName} shift ended.</span>
            </div>
          ))}
          {summary.missingToday.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>Not clocked in today: <strong>{summary.missingToday.join(', ')}</strong></span>
            </div>
          )}
        </div>
      )}

      {/* ── Filters toolbar ── */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Input
            placeholder="Search by guard name or employee ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass"
          />
        </div>
        <Select value={dateFilter} onValueChange={setDateFilter}>
          <SelectTrigger className="w-[130px] glass"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="all">All Dates</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[130px] glass"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Statuses</SelectItem>
            <SelectItem value="PRESENT">Present</SelectItem>
            <SelectItem value="LATE">Late</SelectItem>
            <SelectItem value="INCOMPLETE">Incomplete</SelectItem>
            <SelectItem value="OPEN">Open Session</SelectItem>
          </SelectContent>
        </Select>
        <Select value={shiftFilter} onValueChange={setShiftFilter}>
          <SelectTrigger className="w-[140px] glass"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Shifts</SelectItem>
            {(shiftsData?.shifts ?? []).map((s) => (
              <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={guardFilter} onValueChange={setGuardFilter}>
          <SelectTrigger className="w-[140px] glass"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Guards</SelectItem>
            {(guardsData?.guards ?? []).map((g) => (
              <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="outline" size="sm" onClick={() => { setSearch(''); setDateFilter('today'); setStatusFilter('ALL'); setShiftFilter('all'); setGuardFilter('all') }}>
            <X className="mr-1 h-3.5 w-3.5" /> Clear
          </Button>
        )}
      </div>

      {/* ── Attendance records list ── */}
      {isLoading ? (
        <LoadingState rows={4} />
      ) : records.length === 0 ? (
        <SectionCard>
          <EmptyState icon={CalendarClock} title="No attendance records" description={hasFilters ? 'Try adjusting your filters.' : 'Attendance will appear here once guards clock in.'} />
        </SectionCard>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {records.map((r) => <AttendanceRow key={r.id} rec={r} />)}
        </div>
      )}

      {/* ── Working shift definitions + Leave management ── */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ShiftManager
          shifts={shiftsData?.shifts ?? []}
          onEdit={(s) => { setEditingShift(s); setShiftDialogOpen(true) }}
          onNew={() => { setEditingShift(null); setShiftDialogOpen(true) }}
        />
        <LeaveManager
          leaves={leavesData?.leaves ?? []}
          guards={guardsData?.guards ?? []}
          onNew={() => setLeaveDialogOpen(true)}
        />
      </div>

      {/* Dialogs */}
      {shiftDialogOpen && (
        <ShiftDialog
          shift={editingShift}
          onClose={() => setShiftDialogOpen(false)}
          onSaved={() => { setShiftDialogOpen(false); qc.invalidateQueries({ queryKey: ['shifts'] }) }}
        />
      )}
      {leaveDialogOpen && (
        <LeaveDialog
          guards={guardsData?.guards ?? []}
          onClose={() => setLeaveDialogOpen(false)}
          onSaved={() => { setLeaveDialogOpen(false); qc.invalidateQueries({ queryKey: ['leaves'] }); qc.invalidateQueries({ queryKey: ['guards'] }) }}
        />
      )}
    </div>
  )
}

// ─── Shift definitions manager ───────────────────────────────────────────────
function ShiftManager({ shifts, onEdit, onNew }: {
  shifts: WorkShift[]
  onEdit: (s: WorkShift) => void
  onNew: () => void
}) {
  return (
    <SectionCard>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-violet-500" />
          <h3 className="text-sm font-bold text-foreground">Working Shift Definitions</h3>
        </div>
        <Button size="sm" onClick={onNew} className="bg-violet-600 hover:bg-violet-700">
          <Plus className="mr-1 h-3.5 w-3.5" /> Shift
        </Button>
      </div>
      {shifts.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">
          No shift definitions yet. Create one so late clock-ins can be detected.
        </p>
      ) : (
        <div className="space-y-1.5">
          {shifts.map((s) => (
            <button
              key={s.id}
              onClick={() => onEdit(s)}
              className="glass flex w-full items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-left transition-all hover:border-violet-500/30"
            >
              <div className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                <div>
                  <p className="text-xs font-semibold text-foreground">{s.name}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {s.startTime} – {s.endTime}
                    {s.isOvernight && <span className="ml-1 text-violet-400">· overnight</span>}
                    {s.days && s.days !== 'ALL' && <span className="ml-1">· {s.days}</span>}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-[9px]">{s.assignedGuards ?? 0} guard{s.assignedGuards === 1 ? '' : 's'}</Badge>
                <Pencil className="h-3 w-3 text-muted-foreground" />
              </div>
            </button>
          ))}
        </div>
      )}
    </SectionCard>
  )
}

function ShiftDialog({ shift, onClose, onSaved }: {
  shift: WorkShift | null
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = React.useState({
    name: shift?.name ?? '',
    startTime: shift?.startTime ?? '08:00',
    endTime: shift?.endTime ?? '20:00',
    days: shift?.days ?? 'ALL',
  })
  const m = useMutation({
    mutationFn: async () => {
      if (shift) return api.updateShift(shift.id, form)
      return api.createShift(form)
    },
    onSuccess: () => { toast.success(shift ? 'Shift updated' : 'Shift created'); onSaved() },
    onError: (e: Error) => toast.error(e.message),
  })
  const del = useMutation({
    mutationFn: () => api.deleteShift(shift!.id),
    onSuccess: () => { toast.success('Shift deleted'); onSaved() },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-violet-500" /> {shift ? 'Edit Working Shift' : 'New Working Shift'}
          </DialogTitle>
          <DialogDescription>The guard's expected working hours — used for late attendance detection.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Shift Name</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Night Shift" className="glass" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label>Start Time</Label>
              <Input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} className="glass" />
            </div>
            <div className="space-y-1.5">
              <Label>End Time</Label>
              <Input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} className="glass" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Applicable Days</Label>
            <Select value={form.days} onValueChange={(v) => setForm({ ...form, days: v })}>
              <SelectTrigger className="glass"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Every day</SelectItem>
                <SelectItem value="MON,TUE,WED,THU,FRI">Weekdays (Mon–Fri)</SelectItem>
                <SelectItem value="SAT,SUN">Weekends (Sat–Sun)</SelectItem>
                <SelectItem value="MON,TUE,WED,THU,FRI,SAT">Mon–Sat</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {form.endTime <= form.startTime && (
            <p className="rounded-lg bg-violet-500/10 px-2.5 py-1.5 text-[10px] text-violet-600 dark:text-violet-300">
              Overnight shift — ends the following day (e.g. 20:00 → 08:00).
            </p>
          )}
        </div>
        <DialogFooter className="flex-row">
          {shift && (
            <Button variant="outline" onClick={() => del.mutate()} disabled={del.isPending} className="mr-auto text-rose-600 hover:bg-rose-500/10">
              <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => m.mutate()} disabled={!form.name || m.isPending} className="bg-violet-600 hover:bg-violet-700">
            {m.isPending ? 'Saving...' : 'Save Shift'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Leave management ────────────────────────────────────────────────────────
function LeaveManager({ leaves, guards, onNew }: {
  leaves: any[]
  guards: Guard[]
  onNew: () => void
}) {
  const qc = useQueryClient()
  const cancelM = useMutation({
    mutationFn: (id: string) => api.cancelLeave(id),
    onSuccess: () => { toast.success('Leave cancelled'); qc.invalidateQueries({ queryKey: ['leaves'] }); qc.invalidateQueries({ queryKey: ['guards'] }) },
    onError: (e: Error) => toast.error(e.message),
  })

  const activeLeaves = leaves.filter((l) => l.status === 'APPROVED')

  return (
    <SectionCard>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MoonStar className="h-4 w-4 text-violet-500" />
          <h3 className="text-sm font-bold text-foreground">Leave Records</h3>
        </div>
        <Button size="sm" onClick={onNew} variant="outline">
          <Plus className="mr-1 h-3.5 w-3.5" /> Approve Leave
        </Button>
      </div>
      {activeLeaves.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">No approved leave records.</p>
      ) : (
        <div className="space-y-1.5">
          {activeLeaves.map((l) => (
            <div key={l.id} className={cn('glass flex items-center justify-between rounded-lg border px-3 py-2',
              l.active ? 'border-violet-500/25 bg-violet-500/5' : 'border-white/10 bg-white/5')}>
              <div>
                <p className="text-xs font-semibold text-foreground">{l.guardName}</p>
                <p className="text-[10px] text-muted-foreground">
                  {l.startDate} → {l.endDate}{l.reason ? ` · ${l.reason}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {l.active && <Badge variant="outline" className="text-[9px] text-violet-600 dark:text-violet-300">Active today</Badge>}
                <Button variant="ghost" size="sm" onClick={() => cancelM.mutate(l.id)} className="h-6 px-2 text-[10px] text-rose-600 hover:bg-rose-500/10">
                  Cancel
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-[10px] text-muted-foreground/70">
        Guards on approved leave show an On Leave duty status and cannot clock in until the leave ends or is cancelled.
      </p>
    </SectionCard>
  )
}

function LeaveDialog({ guards, onClose, onSaved }: {
  guards: Guard[]
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = React.useState({ guardId: '', startDate: '', endDate: '', reason: '' })
  const m = useMutation({
    mutationFn: () => api.createLeave({ ...form, guardId: form.guardId }),
    onSuccess: () => { toast.success('Leave approved'); onSaved() },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MoonStar className="h-5 w-5 text-violet-500" /> Approve Leave
          </DialogTitle>
          <DialogDescription>The guard cannot clock in during the approved period.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Guard</Label>
            <Select value={form.guardId} onValueChange={(v) => setForm({ ...form, guardId: v })}>
              <SelectTrigger className="glass"><SelectValue placeholder="Select guard" /></SelectTrigger>
              <SelectContent>
                {guards.map((g) => (
                  <SelectItem key={g.id} value={g.id}>{g.name} · {g.employeeId}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label>Start Date</Label>
              <Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="glass" />
            </div>
            <div className="space-y-1.5">
              <Label>End Date</Label>
              <Input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className="glass" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Reason (optional)</Label>
            <Textarea rows={2} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Annual leave, medical leave..." className="glass" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => m.mutate()} disabled={!form.guardId || !form.startDate || !form.endDate || m.isPending} className="bg-violet-600 hover:bg-violet-700">
            {m.isPending ? 'Approving...' : 'Approve Leave'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Shared small components (kept from the previous view) ─────────────────
function SectionLabel({ icon: Icon, label }: { icon: React.ComponentType<{ className?: string }>; label: string }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <Icon className="h-4 w-4 text-violet-500" />
      <h3 className="text-sm font-bold text-foreground">{label}</h3>
    </div>
  )
}

function InfoTile({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="glass flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-3 py-2">
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <p className="text-[9px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
        <p className="truncate text-xs font-semibold text-foreground">{value}</p>
      </div>
    </div>
  )
}

function PerfTile({ icon: Icon, label, value, tone }: { icon: React.ComponentType<{ className?: string }>; label: string; value: number; tone: string }) {
  const toneCls = tone === 'emerald' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'rose' ? 'text-rose-600 dark:text-rose-400' : tone === 'amber' ? 'text-amber-600 dark:text-amber-400' : tone === 'sky' ? 'text-sky-600 dark:text-sky-400' : 'text-foreground'
  return (
    <div className="glass flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-3 py-2">
      <Icon className={cn('h-4 w-4', toneCls)} />
      <div>
        <p className={cn('text-lg font-bold leading-tight', toneCls)}>{value}</p>
        <p className="text-[9px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
      </div>
    </div>
  )
}

function PatrolHistoryRow({ session, onClick }: { session: any; onClick: () => void }) {
  return (
    <button onClick={onClick} className="glass group flex w-full items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-left transition-all hover:border-violet-500/30">
      <div className="min-w-0">
        <p className="truncate text-xs font-semibold text-foreground">{session.routeName}</p>
        <p className="text-[10px] text-muted-foreground">
          {format(session.startedAt, 'dd MMM, HH:mm')}
          {session.durationMin ? ` · ${session.durationMin} min` : ''}
        </p>
        <div className="mt-0.5 flex items-center gap-2 text-[10px]">
          <span className="text-violet-600">{session.completedCount ?? 0}/{session.totalCheckpoints ?? 0} CPs</span>
          {session.missedCount > 0 && <span className="text-rose-600">{session.missedCount} missed</span>}
          {session.lateCount > 0 && <span className="text-amber-600">{session.lateCount} late</span>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Badge variant="outline" className="text-[9px]">{session.status.replace(/_/g, ' ')}</Badge>
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
      </div>
    </button>
  )
}

function IncidentRow({ incident }: { incident: any }) {
  return (
    <div className="glass flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-xs font-semibold text-foreground">{incident.type.replace(/_/g, ' ')}</p>
          <SeverityBadge severity={incident.severity} />
        </div>
        <p className="truncate text-[10px] text-muted-foreground">{incident.description}</p>
      </div>
      <Badge variant="outline" className="shrink-0 text-[9px]">{incident.status}</Badge>
    </div>
  )
}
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
                  <PerfTile icon={CheckCircle2} label="Completed" value={session.totalCheckpoints ? Math.min(session.completedCount, session.totalCheckpoints) : 0} tone="emerald" />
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