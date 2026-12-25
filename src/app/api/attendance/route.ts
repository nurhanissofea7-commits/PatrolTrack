import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'
import {
  klNow, klDateStr, computeDutyStatus, computePatrolStatus, displayAttendanceStatus,
  isOpenOverdue, createNotificationOnce, shiftAppliesToday, resolveShiftInstance,
} from '@/lib/attendance'

// GET /api/attendance — attendance records with filters + live duty summary.
//   Guards may only read their own records (security enforced here).
//   Supervisors/admins see all guards + today's duty summary.
// Query params: guardId, date (yyyy-MM-dd or 'today'), attendanceStatus
//               (PRESENT|LATE|INCOMPLETE|OPEN|ALL), shiftId, q (name/employeeId search)
export async function GET(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  const url = new URL(req.url)
  const qGuardId = url.searchParams.get('guardId')
  const qDate = url.searchParams.get('date') ?? 'today'
  const qStatus = url.searchParams.get('attendanceStatus') ?? 'ALL'
  const qShift = url.searchParams.get('shiftId')
  const qSearch = (url.searchParams.get('q') ?? '').trim().toLowerCase()

  // ── Guards: restrict to their own records (_firestore rules mirror this)
  let guardIdFilter: string | null = qGuardId
  if (user.role === 'GUARD') {
    if (!user.guardId) return NextResponse.json({ records: [], summary: null })
    if (guardIdFilter && guardIdFilter !== user.guardId) {
      return NextResponse.json({ error: 'Guards can only access their own attendance records.' }, { status: 403 })
    }
    guardIdFilter = user.guardId
  }

  const today = klNow().dateStr
  const dateFilter = qDate === 'today' ? today : qDate

  // ── Load records
  const allRecords = guardIdFilter
    ? await db.attendanceRecord.findMany({ guardId: guardIdFilter })
    : await db.attendanceRecord.findAll()

  // Sort newest first
  allRecords.sort((a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime())

  // Apply filters (server-side; frontend state is never trusted)
  let records = allRecords
  if (qDate !== 'all') records = records.filter((r) => r.attendanceDate === dateFilter)
  if (qShift && qShift !== 'all') records = records.filter((r) => r.shiftId === qShift)
  if (qSearch) {
    records = records.filter((r) =>
      (r.guardName ?? '').toLowerCase().includes(qSearch) ||
      (r.employeeId ?? '').toLowerCase().includes(qSearch),
    )
  }
  if (qStatus !== 'ALL') {
    records = records.filter((r) => {
      const display = displayAttendanceStatus(r)
      if (qStatus === 'OPEN') return !r.clockOutAt
      return display === qStatus
    })
  }

  // Enrich with breaks for the visible records (supervisor break review)
  const enriched: any[] = []
  for (const r of records.slice(0, 200)) {
    const breaks = await db.attendanceBreak.findMany({ attendanceId: r.id })
    breaks.sort((a, b) => new Date(a.breakStartAt).getTime() - new Date(b.breakStartAt).getTime())
    enriched.push({
      id: r.id,
      guardId: r.guardId,
      guardName: r.guardName,
      employeeId: r.employeeId ?? null,
      shiftId: r.shiftId ?? null,
      shiftName: r.shiftName,
      shiftStartTime: r.shiftStartTime ?? null,
      shiftEndTime: r.shiftEndTime ?? null,
      attendanceDate: r.attendanceDate,
      clockInAt: r.clockInAt,
      clockOutAt: r.clockOutAt ?? null,
      status: r.status,
      attendanceStatus: displayAttendanceStatus(r),
      lateMinutes: r.lateMinutes ?? 0,
      dutyStatus: r.dutyStatus ?? 'OFF_DUTY',
      totalWorkingMinutes: r.totalWorkingMinutes ?? null,
      totalBreakMinutes: r.totalBreakMinutes ?? 0,
      openOverdue: isOpenOverdue(r),
      breaks: breaks.map((b) => ({
        id: b.id,
        breakStartAt: b.breakStartAt,
        breakEndAt: b.breakEndAt ?? null,
        breakDurationMinutes: b.breakDurationMinutes ?? null,
      })),
    })
  }

  // ── Today's duty summary (supervisor/admin only)
  let summary: {
    totalGuards: number; onDuty: number; onBreak: number; offDuty: number; onPatrol: number
    lateToday: number; missingToday: string[]; openOverdue: { guardName: string; shiftName: string }[]
  } | null = null

  if (user.role !== 'GUARD') {
    const guards = await db.guard.findAll()
    let onDuty = 0, onBreak = 0, offDuty = 0, onPatrol = 0
    const missingToday: string[] = []
    const openOverdue: { guardName: string; shiftName: string }[] = []
    const activeSessions = await db.patrolSession.findMany({ status: 'ACTIVE' })

    for (const g of guards) {
      const { dutyStatus } = await computeDutyStatus(g.id, g.status)
      if (dutyStatus === 'ON_DUTY') onDuty++
      else if (dutyStatus === 'ON_BREAK') onBreak++
      else offDuty++
      const gSessions = activeSessions.filter((s) => s.guardId === g.id)
      if (computePatrolStatus(gSessions) === 'ON_PATROL') onPatrol++
    }

    // Late count for today
    const lateToday = allRecords.filter((r) => r.attendanceDate === today && r.lateMinutes > 0).length

    // Guards with an assigned working shift that applies today but have not
    // clocked in well past the shift start → notify supervisor (deduplicated)
    for (const g of guards) {
      if (!g.workShiftId) continue
      const ws = await db.workShift.findById(g.workShiftId)
      if (!ws) continue
      const { dayShort } = klNow()
      if (!shiftAppliesToday(ws, dayShort)) continue
      const inst = resolveShiftInstance(ws, new Date())
      const nowMs = Date.now()
      if (nowMs < inst.start.getTime() + 30 * 60000) continue // 30 min look-ahead before flagging
      const hasToday = allRecords.some((r) => r.guardId === g.id && r.attendanceDate === today)
      if (hasToday) continue
      const gUser = await db.user.findById(g.userId)
      missingToday.push(gUser?.name ?? 'Unknown')
      await createNotificationOnce({
        type: 'ATTENDANCE_MISSING',
        title: 'Guard Has Not Clocked In',
        message: `${gUser?.name ?? 'Guard'} has not clocked in for the ${ws.name} shift today.`,
        priority: 'HIGH',
        relatedId: `missing:${g.id}:${today}`,
      })
    }

    // Open sessions past shift end (never auto-closed — supervisor is notified)
    for (const r of allRecords) {
      if (r.attendanceDate === today && isOpenOverdue(r)) {
        const g = guards.find((x) => x.id === r.guardId)
        const gUser = g ? await db.user.findById(g.userId) : null
        openOverdue.push({ guardName: gUser?.name ?? r.guardName ?? 'Unknown', shiftName: r.shiftName ?? '—' })
        await createNotificationOnce({
          type: 'ATTENDANCE_OPEN_OVERDUE',
          title: 'Attendance Still Open After Shift End',
          message: `${gUser?.name ?? r.guardName ?? 'Guard'} has not clocked out after the ${r.shiftName ?? 'assigned'} shift ended.`,
          priority: 'HIGH',
          relatedId: `open-overdue:${r.id}`,
        })
      }
    }

    summary = { totalGuards: guards.length, onDuty, onBreak, offDuty, onPatrol, lateToday, missingToday, openOverdue }
  }

  return NextResponse.json({ records: enriched, summary })
}