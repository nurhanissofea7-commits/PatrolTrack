// PatrolTrack – Attendance & Duty Management server helpers
// ─────────────────────────────────────────────────────────────────────────────
// Implements:
//  - Duty status resolution (OFF_DUTY | ON_DUTY | ON_BREAK | ON_LEAVE | EMERGENCY)
//    kept INDEPENDENT from patrol status (derived from active patrolSessions).
//  - Working shift resolution incl. overnight shifts (Asia/Kuala_Lumpur timezone).
//  - Late attendance calculation with configurable grace period.
//  - Duplicate-session prevention using Firestore transactions.
// ─────────────────────────────────────────────────────────────────────────────
import { db } from './firebase'

export const ATT_TZ = 'Asia/Kuala_Lumpur'

export type DutyStatus = 'ON_DUTY' | 'OFF_DUTY' | 'ON_BREAK' | 'ON_LEAVE' | 'EMERGENCY'
export type AttendanceResult = 'PRESENT' | 'LATE' | 'INCOMPLETE'

// ─── Timezone helpers (Asia/Kuala_Lumpur) ────────────────────────────────────

export function klNow(): { dateStr: string; minutesOfDay: number; dayShort: string } {
  // en-CA locale → "YYYY-MM-DD"; Asia/Kuala_Lumpur is fixed UTC+8 (no DST)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ATT_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short',
  }).formatToParts(new Date())
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return {
    dateStr: `${get('year')}-${get('month')}-${get('day')}`,
    minutesOfDay: Number(get('hour')) * 60 + Number(get('minute')),
    dayShort: get('weekday'),
  }
}

export function klDateStr(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ATT_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d)
}

// Convert "HH:mm" → minutes of day
export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '00:00').split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

// ─── Shift resolution (supports overnight shifts) ───────────────────────────
// A shift is "overnight" when endTime <= startTime (e.g. 20:00 → 08:00).
// Given a reference Date, returns the concrete start/end Date instances of the
// shift occurrence that *contains or is upcoming for* that reference moment.
export function resolveShiftInstance(
  shift: { startTime: string; endTime: string },
  now: Date = new Date(),
): { start: Date; end: Date; isOvernight: boolean } {
  const startMin = hhmmToMinutes(shift.startTime)
  const endMin = hhmmToMinutes(shift.endTime)
  const isOvernight = endMin <= startMin

  // Build "today @ startTime" in KL wall-clock terms, expressed as UTC ms.
  // KL is UTC+8: todayAt(hh, mm) = KL midnight of today + offset.
  const klMidnightUtcMs = Date.parse(`${klDateStr(now)}T00:00:00+08:00`)
  const todayStart = new Date(klMidnightUtcMs + startMin * 60000)

  if (!isOvernight) {
    // Same-day shift: occurrence starting today.
    return { start: todayStart, end: new Date(klMidnightUtcMs + endMin * 60000), isOvernight }
  }
  // Overnight shift. The occurrence relevant to "now":
  //  - if now >= today@start → today's occurrence (ends tomorrow)
  //  - else (early morning before endTime) → yesterday's occurrence (ends today)
  const tomorrowEnd = new Date(klMidnightUtcMs + 86400000 + endMin * 60000)
  if (now.getTime() >= todayStart.getTime()) {
    return { start: todayStart, end: tomorrowEnd, isOvernight }
  }
  const yesterdayStart = new Date(klMidnightUtcMs - 86400000 + startMin * 60000)
  const todayEnd = new Date(klMidnightUtcMs + endMin * 60000)
  return { start: yesterdayStart, end: todayEnd, isOvernight }
}

// Does the shift apply on the given weekday? days: "ALL" or "MON,TUE,...".
export function shiftAppliesToday(shift: { days?: string }, dayShort?: string): boolean {
  if (!shift.days || shift.days === 'ALL' || shift.days === '*') return true
  const days = shift.days.toUpperCase()
  return dayShort ? days.includes(dayShort.toUpperCase()) : true
}

// ─── Late calculation ────────────────────────────────────────────────────────
// Returns late minutes for a clock-in at `clockInAt` against a shift that
// started at `shiftStart`. Overnight-safe (uses absolute ms difference).
export function computeLateMinutes(clockInAt: Date, shiftStart: Date, graceMinutes: number): number {
  const diffMin = Math.round((clockInAt.getTime() - shiftStart.getTime()) / 60000)
  if (diffMin <= graceMinutes) return 0
  return diffMin - graceMinutes
}

// ─── Settings ────────────────────────────────────────────────────────────────
export async function getAttendanceSettings(): Promise<{ graceMinutes: number }> {
  const s = await db.systemSetting.findOne('key', 'attendance.graceMinutes')
  const grace = s ? Math.max(0, Number(s.value) || 0) : 0
  return { graceMinutes: Number.isFinite(grace) ? grace : 0 }
}

// ─── Open attendance / active break lookups ─────────────────────────────────
export async function getOpenAttendance(guardId: string) {
  const recs = await db.attendanceRecord.findMany({ guardId, status: 'OPEN' })
  return recs[0] ?? null
}

export async function getActiveBreak(guardId: string) {
  const breaks = await db.attendanceBreak.findMany({ guardId, breakEndAt: null })
  return breaks[0] ?? null
}

export async function getActivePatrol(guardId: string) {
  const sessions = await db.patrolSession.findMany({ guardId, status: 'ACTIVE' })
  return sessions[0] ?? null
}

// ─── Approved leave covering a KL date ──────────────────────────────────────
export async function getActiveLeave(guardId: string, dateStr: string) {
  const leaves = await db.leaveRecord.findMany({ guardId, status: 'APPROVED' })
  return leaves.find((l) => l.startDate <= dateStr && l.endDate >= dateStr) ?? null
}

// ─── Duty status resolution (source of truth: attendance + leave + SOS) ──────
// NEVER derived from login state. Patrol status is deliberately NOT part of
// this computation — it is derived from active patrol sessions by the callers.
export async function computeDutyStatus(guardId: string, guardStatusField: string): Promise<{
  dutyStatus: DutyStatus
  openAttendance: any | null
  activeBreak: any | null
  activeLeave: any | null
}> {
  const openAttendance = await getOpenAttendance(guardId)
  const activeBreak = openAttendance ? await getActiveBreak(guardId) : null
  const { dateStr } = klNow()
  const activeLeave = openAttendance ? null : await getActiveLeave(guardId, dateStr)

  let dutyStatus: DutyStatus = 'OFF_DUTY'
  if (guardStatusField === 'EMERGENCY') dutyStatus = 'EMERGENCY'
  else if (activeBreak) dutyStatus = 'ON_BREAK'
  else if (openAttendance) dutyStatus = 'ON_DUTY'
  else if (activeLeave) dutyStatus = 'ON_LEAVE'
  return { dutyStatus, openAttendance, activeBreak, activeLeave }
}

// ─── Patrol status resolution (independent of duty status) ───────────────────
// ON_PATROL  → guard has an ACTIVE patrol session
// COMPLETED  → most recent session today completed
// NOT_ON_PATROL → otherwise (Delayed/Missed remain schedule-level indicators)
export function computePatrolStatus(sessions: any[]): 'ON_PATROL' | 'COMPLETED' | 'NOT_ON_PATROL' {
  if (sessions.some((s) => s.status === 'ACTIVE')) return 'ON_PATROL'
  const today = klDateStr(new Date())
  const todayDone = sessions
    .filter((s) => klDateStr(new Date(s.startedAt)) === today)
    .some((s) => s.status === 'COMPLETED' || s.status === 'COMPLETED_WITH_ISSUES')
  return todayDone ? 'COMPLETED' : 'NOT_ON_PATROL'
}

// ─── Display status for an attendance record ─────────────────────────────────
// OPEN records past their shift end remain open (never auto-clocked-out) but are
// surfaced to supervisors as overdue. attendanceStatus PRESENT/LATE is fixed at
// clock-in; INCOMPLETE flags an open (not yet clocked-out) session.
export function displayAttendanceStatus(rec: any): AttendanceResult {
  if (rec.clockOutAt) return (rec.attendanceStatus === 'LATE' ? 'LATE' : 'PRESENT') as AttendanceResult
  // still open — incomplete until clocked out
  return (rec.attendanceStatus === 'LATE' ? 'LATE' : 'INCOMPLETE') as AttendanceResult
}

export function isOpenOverdue(rec: any): boolean {
  if (rec.clockOutAt || !rec.shiftEndAt) return false
  return Date.now() > new Date(rec.shiftEndAt).getTime() + 60 * 60 * 1000 // 1h tolerance
}

// ─── Guard helpers ───────────────────────────────────────────────────────────
export async function getGuardInfo(guardId: string): Promise<{ guard: any; user: any } | null> {
  const guard = await db.guard.findById(guardId)
  if (!guard) return null
  const user = await db.user.findById(guard.userId)
  return { guard, user }
}

export async function resolveGuardWorkShift(guard: any): Promise<any | null> {
  if (guard.workShiftId) {
    const ws = await db.workShift.findById(guard.workShiftId)
    if (ws) return ws
  }
  return null
}

// ─── Notifications (deduplicated) ────────────────────────────────────────────
export async function createNotificationOnce(opts: {
  type: string; title: string; message: string; priority?: string; relatedId: string
}) {
  const existing = await db.notification.findOne('relatedId', opts.relatedId)
  if (existing && existing.type === opts.type) return // already notified
  await db.notification.create({
    audience: 'SUPERVISOR',
    type: opts.type,
    title: opts.title,
    message: opts.message,
    priority: opts.priority ?? 'NORMAL',
    relatedId: opts.relatedId,
    read: false,
  })
}

// ─── Audit log helper ────────────────────────────────────────────────────────
export async function audit(reqLike: { headers: { get: (k: string) => string | null } }, entry: {
  userId: string | null; action: string; entity: string; entityId?: string | null; details: string
}) {
  await db.auditLog.create({
    userId: entry.userId,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId ?? null,
    details: entry.details,
    ip: reqLike.headers.get('x-forwarded-for') || undefined,
    deviceInfo: reqLike.headers.get('user-agent') || undefined,
  })
}

// ─── Late-minutes duration formatting (server-side enrichment) ────────────────
export function minutesToHHMM(mins: number): string {
  const h = Math.floor(mins / 60)
  const m = Math.round(mins % 60)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}