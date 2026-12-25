'use client'
import * as React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { toast } from 'sonner'
import {
  Clock, LogIn as ClockIn, LogOut as ClockOut, Coffee, CalendarClock, AlertTriangle, Timer,
  MoonStar, BadgeCheck, Info,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { safeFormat as format, toDate } from '@/lib/dates'
import type { GuardAttendanceMe } from '@/lib/types'

// ─────────────────────────────────────────────────────────────────────────────
// GUARD ATTENDANCE — Home card + History list for the guard account.
// Duty status and patrol status are displayed independently; clock-in/out and
// breaks call the server APIs which validate everything against Firestore.
// ─────────────────────────────────────────────────────────────────────────────

const DUTY_STYLE: Record<string, { label: string; color: string; bg: string; dot: string }> = {
  ON_DUTY: { label: 'On Duty', color: 'text-sky-300', bg: 'bg-sky-500/15', dot: 'bg-sky-500' },
  ON_BREAK: { label: 'On Break', color: 'text-amber-300', bg: 'bg-amber-500/15', dot: 'bg-amber-500' },
  ON_LEAVE: { label: 'On Leave', color: 'text-violet-300', bg: 'bg-violet-500/15', dot: 'bg-violet-500' },
  OFF_DUTY: { label: 'Off Duty', color: 'text-slate-400', bg: 'bg-slate-500/15', dot: 'bg-slate-400' },
  EMERGENCY: { label: 'Emergency', color: 'text-rose-300', bg: 'bg-rose-500/15', dot: 'bg-rose-500' },
}

function fmtDuration(mins: number): string {
  const h = Math.floor(mins / 60)
  const m = Math.round(mins % 60)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

function sinceMinutes(from: any): number {
  const d = toDate(from)
  return d ? Math.max(0, Math.round((Date.now() - d.getTime()) / 60000)) : 0
}

// ─── Home attendance card ───────────────────────────────────────────────────
export function GuardAttendanceCard({ guardId, simulated }: { guardId: string; simulated?: boolean }) {
  const qc = useQueryClient()
  const [confirmAction, setConfirmAction] = React.useState<null | 'clock-in' | 'clock-out'>(null)
  const [nowTick, setNowTick] = React.useState(Date.now())

  // Real guard account → /api/attendance/me. Simulator preview → filtered list.
  const { data: me } = useQuery({
    queryKey: ['attendance', 'me', guardId],
    queryFn: api.myAttendance,
    enabled: !simulated,
    refetchInterval: 15000,
  })
  const { data: sim } = useQuery({
    queryKey: ['attendance', 'guard', guardId],
    queryFn: () => api.attendance({ guardId, date: 'today' }),
    enabled: !!simulated,
    refetchInterval: 15000,
  })
  const { data: simAll } = useQuery({
    queryKey: ['attendance', 'guard-all', guardId],
    queryFn: () => api.attendance({ guardId, date: 'all' }),
    enabled: !!simulated,
    refetchInterval: 30000,
  })

  // Unify both sources into one shape
  const info: GuardAttendanceMe | null = React.useMemo(() => {
    if (!simulated && me) return me
    if (simulated && sim && simAll) {
      const recs = [...simAll.records].sort(
        (a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime(),
      )
      const todayRec = recs.find((r) => r.attendanceDate === new Date().toISOString().slice(0, 10)) ?? recs[0] ?? null
      const activeBreak = recs.find((r) => !r.clockOutAt && r.breaks.some((b) => !b.breakEndAt))
      return {
        dutyStatus: (todayRec?.dutyStatus as any) ?? 'OFF_DUTY',
        patrolStatus: 'NOT_ON_PATROL',
        shiftInfo: todayRec ? {
          id: todayRec.shiftId ?? '', name: todayRec.shiftName,
          startTime: todayRec.shiftStartTime ?? '', endTime: todayRec.shiftEndTime ?? '',
          isOvernight: false, todayStart: null, todayEnd: null, appliesToday: true,
        } : null,
        today: todayRec ? {
          id: todayRec.id, clockInAt: todayRec.clockInAt, clockOutAt: todayRec.clockOutAt,
          attendanceStatus: todayRec.attendanceStatus, lateMinutes: todayRec.lateMinutes,
          totalBreakMinutes: todayRec.totalBreakMinutes,
        } : null,
        activeBreak: activeBreak ? { breakStartAt: activeBreak.breaks.find((b) => !b.breakEndAt)!.breakStartAt } : null,
        activeLeave: null,
        history: recs.slice(0, 30).map((r) => ({
          id: r.id, attendanceDate: r.attendanceDate, shiftName: r.shiftName,
          clockInAt: r.clockInAt, clockOutAt: r.clockOutAt,
          attendanceStatus: r.attendanceStatus, lateMinutes: r.lateMinutes,
          totalWorkingMinutes: r.totalWorkingMinutes, totalBreakMinutes: r.totalBreakMinutes,
        })),
      }
    }
    return null
  }, [simulated, me, sim, simAll])

  // 1-second tick only while a session/break is running (for live elapsed time)
  const hasRunningSession = !!(info?.today && !info.today.clockOutAt)
  React.useEffect(() => {
    if (!hasRunningSession && !info?.activeBreak) return
    const t = setInterval(() => setNowTick(Date.now()), 30000)
    return () => clearInterval(t)
  }, [hasRunningSession, info?.activeBreak])
  void nowTick

  // ── Actions (server validates everything; guards only affect their own record)
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['attendance'] })
    qc.invalidateQueries({ queryKey: ['guards'] })
  }

  const clockInM = useMutation({
    mutationFn: () => api.clockIn(),
    onSuccess: () => { toast.success('Clocked in successfully'); setConfirmAction(null); invalidate() },
    onError: (e: Error) => { toast.error(e.message); setConfirmAction(null) },
  })
  const clockOutM = useMutation({
    mutationFn: () => api.clockOut(),
    onSuccess: () => { toast.success('Clocked out — attendance recorded'); setConfirmAction(null); invalidate() },
    onError: (e: Error) => { toast.error(e.message); setConfirmAction(null) },
  })
  const startBreakM = useMutation({
    mutationFn: () => api.startBreak(),
    onSuccess: () => { toast.success('Break started'); invalidate() },
    onError: (e: Error) => toast.error(e.message),
  })
  const endBreakM = useMutation({
    mutationFn: () => api.endBreak(),
    onSuccess: () => { toast.success('Break ended — back on duty'); invalidate() },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!info) return null

  const duty = DUTY_STYLE[info.dutyStatus] ?? DUTY_STYLE.OFF_DUTY
  const onDuty = info.dutyStatus === 'ON_DUTY'
  const onBreak = info.dutyStatus === 'ON_BREAK'
  const onLeave = info.dutyStatus === 'ON_LEAVE'
  const offDuty = info.dutyStatus === 'OFF_DUTY'
  const today = info.today
  const shift = info.shiftInfo

  // Elapsed working time (excludes breaks)
  const workedMin = today && !today.clockOutAt
    ? Math.max(0, sinceMinutes(today.clockInAt) - today.totalBreakMinutes)
    : null
  const breakMin = info.activeBreak ? sinceMinutes(info.activeBreak.breakStartAt) : null
  const late = today && today.lateMinutes > 0

  return (
    <div className="overflow-hidden rounded-2xl glass border border-white/10 bg-white/5">
      {/* ── Card header: Attendance + duty badge ── */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/15">
            <Clock className="h-3.5 w-3.5 text-violet-500" />
          </div>
          <p className="text-sm font-bold text-foreground">Attendance</p>
        </div>
        <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider', duty.bg, duty.color)}>
          <span className={cn('h-1.5 w-1.5 rounded-full', duty.dot)} />
          {duty.label}
        </span>
      </div>

      <div className="space-y-3 px-4 py-3">
        {/* ── Shift info ── */}
        {shift ? (
          <div className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground">{shift.name}</p>
                <p className="text-[10px] text-muted-foreground">
                  {shift.startTime} – {shift.endTime}
                  {shift.isOvernight && <span className="ml-1 text-violet-400">· overnight</span>}
                  {!shift.appliesToday && <span className="ml-1 text-amber-400">· not scheduled today</span>}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-xl bg-amber-500/5 px-3 py-2 text-[11px] text-amber-600 dark:text-amber-300">
            <Info className="h-3.5 w-3.5 shrink-0" />
            No working shift assigned — clock-ins are recorded without shift reference.
          </div>
        )}

        {/* ── Approved leave ── */}
        {onLeave && info.activeLeave && (
          <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <MoonStar className="h-4 w-4 text-violet-400" />
              <p className="text-xs font-bold text-violet-300">On Approved Leave</p>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {info.activeLeave.startDate} → {info.activeLeave.endDate}
              {info.activeLeave.reason ? ` · ${info.activeLeave.reason}` : ''}
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground/70">Clock-in is disabled until the leave is cancelled or expires.</p>
          </div>
        )}

        {/* ── Times row ── */}
        <div className="grid grid-cols-3 gap-2">
          <TimeTile icon={ClockIn} label="Clock In" value={today ? format(today.clockInAt, 'HH:mm') : '—'} />
          <TimeTile icon={ClockOut} label="Clock Out" value={today?.clockOutAt ? format(today.clockOutAt, 'HH:mm') : onDuty || onBreak ? '—' : '—'} />
          <TimeTile icon={Timer} label="Worked" value={workedMin != null ? fmtDuration(workedMin) : today?.clockOutAt && today.clockInAt ? fmtDuration(Math.max(0, Math.round((new Date(today.clockOutAt).getTime() - new Date(today.clockInAt).getTime()) / 60000) - today.totalBreakMinutes)) : '—'} />
        </div>

        {/* ── Attendance indicator ── */}
        {today && (
          <div className={cn('flex items-center justify-between rounded-xl px-3 py-2',
            late ? 'bg-amber-500/10 border border-amber-500/25' : 'bg-emerald-500/10 border border-emerald-500/20')}>
            <div className="flex items-center gap-1.5">
              {late ? <AlertTriangle className="h-3.5 w-3.5 text-amber-500" /> : <BadgeCheck className="h-3.5 w-3.5 text-emerald-500" />}
              <p className={cn('text-[11px] font-bold uppercase tracking-wide', late ? 'text-amber-600 dark:text-amber-300' : 'text-emerald-600 dark:text-emerald-300')}>
                {late ? `Late · ${today.lateMinutes} min` : 'Present · On Time'}
              </p>
            </div>
            <p className="text-[10px] text-muted-foreground">Breaks today: {fmtDuration(today.totalBreakMinutes)}</p>
          </div>
        )}

        {/* ── Active break banner ── */}
        {onBreak && breakMin != null && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Coffee className="h-4 w-4 text-amber-500" />
                <div>
                  <p className="text-xs font-bold text-amber-600 dark:text-amber-300">On Break</p>
                  <p className="text-[10px] text-muted-foreground">Started {format(info.activeBreak?.breakStartAt, 'HH:mm')}</p>
                </div>
              </div>
              <p className="text-xs font-semibold text-foreground">{fmtDuration(breakMin)}</p>
            </div>
          </div>
        )}

        {/* ── Action buttons ── */}
        {simulated ? (
          <p className="rounded-lg bg-white/5 px-2.5 py-2 text-center text-[10px] text-muted-foreground">
            Simulator preview — attendance actions are disabled. Guards clock in from their own account.
          </p>
        ) : offDuty || onLeave ? (
          <button
            onClick={() => setConfirmAction('clock-in')}
            disabled={onLeave || clockInM.isPending}
            className="w-full rounded-xl bg-violet-600 py-3 text-sm font-bold text-white shadow-lg shadow-violet-500/25 transition-all hover:bg-violet-700 active:scale-[0.98] disabled:opacity-50"
          >
            {clockInM.isPending ? 'Clocking In...' : 'Clock In'}
          </button>
        ) : onBreak ? (
          <button
            onClick={() => endBreakM.mutate()}
            disabled={endBreakM.isPending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 py-3 text-sm font-bold text-white shadow-lg shadow-sky-500/25 transition-all hover:bg-sky-700 active:scale-[0.98] disabled:opacity-50"
          >
            <Coffee className="h-4 w-4" />
            {endBreakM.isPending ? 'Ending Break...' : 'End Break'}
          </button>
        ) : onDuty ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => startBreakM.mutate()}
              disabled={startBreakM.isPending}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 py-2.5 text-xs font-bold text-amber-600 dark:text-amber-300 transition-all hover:bg-amber-500/25 active:scale-[0.98] disabled:opacity-50"
            >
              <Coffee className="h-3.5 w-3.5" />
              {startBreakM.isPending ? 'Starting...' : 'Start Break'}
            </button>
            <button
              onClick={() => setConfirmAction('clock-out')}
              disabled={clockOutM.isPending}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-600/90 py-2.5 text-xs font-bold text-white transition-all hover:bg-rose-700 active:scale-[0.98] disabled:opacity-50"
            >
              <ClockOut className="h-3.5 w-3.5" />
              {clockOutM.isPending ? 'Clocking Out...' : 'Clock Out'}
            </button>
          </div>
        ) : null}
      </div>

      {/* ── Clock in confirmation ── */}
      {confirmAction === 'clock-in' && (
        <ConfirmSheet
          title="Clock In Now?"
          desc={`Your attendance starts now with a server timestamp.${shift ? ` Shift: ${shift.name} (${shift.startTime} – ${shift.endTime}).` : ''}`}
          confirmLabel="Clock In"
          pending={clockInM.isPending}
          onCancel={() => setConfirmAction(null)}
          onConfirm={() => clockInM.mutate()}
        />
      )}
      {confirmAction === 'clock-out' && (
        <ConfirmSheet
          title="Clock Out Now?"
          desc={workedMin != null ? `You have worked ${fmtDuration(workedMin)} (breaks excluded). Your attendance session will be closed.` : 'Your attendance session will be closed.'}
          confirmLabel="Clock Out"
          pending={clockOutM.isPending}
          tone="rose"
          onCancel={() => setConfirmAction(null)}
          onConfirm={() => clockOutM.mutate()}
        />
      )}
    </div>
  )
}

// ─── Small tiles ─────────────────────────────────────────────────────────────
function TimeTile({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/5 px-2.5 py-2 text-center">
      <Icon className="mx-auto h-3.5 w-3.5 text-muted-foreground" />
      <p className="mt-0.5 text-sm font-bold text-foreground">{value}</p>
      <p className="text-[9px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
    </div>
  )
}

// ─── Inline confirm sheet ────────────────────────────────────────────────────
function ConfirmSheet({ title, desc, confirmLabel, pending, tone, onCancel, onConfirm }: {
  title: string; desc: string; confirmLabel: string; pending: boolean
  tone?: 'violet' | 'rose'; onCancel: () => void; onConfirm: () => void
}) {
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/70 backdrop-blur-sm" onClick={onCancel}>
      <div
        className="w-full max-w-[420px] rounded-t-2xl border border-white/10 bg-slate-900 p-5 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-base font-bold text-foreground">{title}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{desc}</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button onClick={onCancel} className="rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-bold text-foreground transition-colors hover:bg-white/10">
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={pending}
            className={cn(
              'rounded-xl py-2.5 text-xs font-bold text-white transition-all active:scale-[0.98] disabled:opacity-50',
              tone === 'rose' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-violet-600 hover:bg-violet-700',
            )}
          >
            {pending ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Guard attendance history (used inside the History tab) ─────────────────
export function GuardAttendanceHistory({ guardId, simulated }: { guardId: string; simulated?: boolean }) {
  const { data: me, isLoading } = useQuery({
    queryKey: ['attendance', 'me', guardId],
    queryFn: api.myAttendance,
    enabled: !simulated,
  })
  const { data: sim } = useQuery({
    queryKey: ['attendance', 'guard-all', guardId],
    queryFn: () => api.attendance({ guardId, date: 'all' }),
    enabled: !!simulated,
  })

  const records = React.useMemo(() => {
    if (!simulated && me) return me.history
    if (simulated && sim) return sim.records.map((r) => ({
      id: r.id, attendanceDate: r.attendanceDate, shiftName: r.shiftName,
      clockInAt: r.clockInAt, clockOutAt: r.clockOutAt,
      attendanceStatus: r.attendanceStatus, lateMinutes: r.lateMinutes,
      totalWorkingMinutes: r.totalWorkingMinutes, totalBreakMinutes: r.totalBreakMinutes,
      openOverdue: r.openOverdue,
    }))
    return []
  }, [simulated, me, sim])

  if (isLoading) {
    return <p className="py-6 text-center text-xs text-muted-foreground">Loading attendance history...</p>
  }
  if (records.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <Clock className="h-8 w-8 text-muted-foreground/40" />
        <p className="text-sm font-semibold text-foreground">No attendance records yet</p>
        <p className="text-xs text-muted-foreground">Your clock-in/out history will appear here.</p>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {records.map((r) => {
        const late = r.lateMinutes > 0
        return (
          <div key={r.id} className={cn('glass rounded-xl border p-3',
            late ? 'border-amber-500/25 bg-amber-500/5' : 'border-white/10 bg-white/5')}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-xs font-bold text-foreground">{r.attendanceDate}</p>
                  <p className="text-[10px] text-muted-foreground">{r.shiftName}</p>
                </div>
              </div>
              <span className={cn('rounded-full px-2 py-0.5 text-[9px] font-bold uppercase',
                r.clockOutAt == null ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
                : late ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300')}>
                {r.clockOutAt == null ? (r.openOverdue ? 'Open · overdue' : 'Open') : late ? `Late ${r.lateMinutes}m` : 'Present'}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              <MiniStat label="Clock In" value={format(r.clockInAt, 'dd MMM · HH:mm')} />
              <MiniStat label="Clock Out" value={r.clockOutAt ? format(r.clockOutAt, 'HH:mm') : '—'} />
              <MiniStat label="Worked" value={r.totalWorkingMinutes != null ? fmtDuration(r.totalWorkingMinutes) : '—'} />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
              <span>Break: {fmtDuration(r.totalBreakMinutes ?? 0)}</span>
              {late && <span className="text-amber-600 dark:text-amber-400">Late by {r.lateMinutes} min</span>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-white/5 px-2 py-1.5">
      <p className="text-[11px] font-semibold text-foreground">{value}</p>
      <p className="text-[9px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
    </div>
  )
}