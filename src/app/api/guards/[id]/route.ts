import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'
import {
  klNow, computeDutyStatus, computePatrolStatus, displayAttendanceStatus,
  isOpenOverdue, audit,
} from '@/lib/attendance'

// GET  /api/guards/[id] — full guard detail incl. attendance overview + history
// PATCH /api/guards/[id] — assign/unassign a WORKING shift (supervisor/admin)
//                           body: { workShiftId: string | null }

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const guard = await db.guard.findById(id)
  if (!guard) return NextResponse.json({ error: 'Guard not found' }, { status: 404 })

  const user = await db.user.findById(guard.userId)
  let supervisor = null
  if (guard.supervisorId) {
    const sup = await db.supervisor.findById(guard.supervisorId)
    if (sup) {
      const supUser = await db.user.findById(sup.userId)
      supervisor = { id: sup.id, name: supUser?.name || 'Unknown' }
    }
  }

  const sessions = await db.patrolSession.findMany({ guardId: id })
  // Sort by startedAt desc
  sessions.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())

  const incidents = await db.incident.findMany({ guardId: id })
  incidents.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  // ── Attendance: current duty + today's record + recent history (last 30)
  const { dutyStatus, openAttendance, activeBreak, activeLeave } = await computeDutyStatus(id, guard.status)
  const patrolStatus = computePatrolStatus(sessions)
  const today = klNow().dateStr

  const attendanceRecords = await db.attendanceRecord.findMany({ guardId: id })
  attendanceRecords.sort((a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime())
  const todayRecord = attendanceRecords.find((r) => r.attendanceDate === today) ?? null

  const attendanceHistory: any[] = []
  for (const r of attendanceRecords.slice(0, 30)) {
    const breaks = await db.attendanceBreak.findMany({ attendanceId: r.id })
    breaks.sort((a, b) => new Date(a.breakStartAt).getTime() - new Date(b.breakStartAt).getTime())
    attendanceHistory.push({
      id: r.id,
      attendanceDate: r.attendanceDate,
      shiftName: r.shiftName,
      clockInAt: r.clockInAt,
      clockOutAt: r.clockOutAt ?? null,
      attendanceStatus: displayAttendanceStatus(r),
      lateMinutes: r.lateMinutes ?? 0,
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

  // ── Assigned working shift (with times)
  let workShift: { id: string; name: string; startTime: string; endTime: string; days: string } | null = null
  if (guard.workShiftId) {
    const ws = await db.workShift.findById(guard.workShiftId)
    if (ws) workShift = { id: ws.id, name: ws.name, startTime: ws.startTime, endTime: ws.endTime, days: ws.days ?? 'ALL' }
  }

  // Enrich sessions with route name
  const enrichedSessions: any[] = []
  for (const s of sessions.slice(0, 20)) {
    const route = await db.patrolRoute.findById(s.routeId)
    const verifications = await db.checkpointVerification.findMany({ sessionId: s.id })
    const sessionIncidents = await db.incident.findMany({ sessionId: s.id })
    enrichedSessions.push({
      id: s.id,
      routeName: route?.name || 'Unknown',
      status: s.status,
      startedAt: s.startedAt,
      endedAt: s.endedAt || null,
      durationMin: s.durationMin ?? null,
      completedCount: s.completedCount || 0,
      missedCount: s.missedCount || 0,
      lateCount: s.lateCount || 0,
      totalCheckpoints: s.totalCheckpoints || 0,
      suspiciousFlags: s.suspiciousFlags || 0,
      report: s.report || null,
      scheduleName: null,
    })
    void verifications
  }

  const enrichedIncidents = incidents.slice(0, 10).map((i) => ({
    id: i.id,
    type: i.type,
    description: i.description,
    severity: i.severity,
    status: i.status,
    occurredAt: i.occurredAt,
    locationLabel: i.locationLabel || null,
  }))

  return NextResponse.json({
    guard: {
      id: guard.id,
      employeeId: guard.employeeId,
      name: user?.name || 'Unknown',
      email: user?.email || '',
      phone: user?.phone || null,
      avatarColor: user?.avatarColor || 'emerald',
      rank: guard.rank,
      shift: guard.shift,
      status: dutyStatus,
      dutyStatus,
      patrolStatus,
      isOnline: guard.isOnline,
      rating: guard.rating || 5,
      supervisor,
      workShift,
      currentLat: guard.currentLat ?? null,
      currentLng: guard.currentLng ?? null,
      currentAccuracy: guard.currentAccuracy ?? null,
      lastLocationAt: guard.lastLocationAt || null,
      batteryLevel: guard.batteryLevel ?? null,
      deviceInfo: guard.deviceInfo ?? null,
      licenseNumber: guard.licenseNumber ?? null,
      hireDate: guard.hireDate || new Date(),
    },
    attendance: {
      dutyStatus,
      patrolStatus,
      workShift,
      activeLeave: activeLeave ? { startDate: activeLeave.startDate, endDate: activeLeave.endDate, reason: activeLeave.reason ?? null } : null,
      today: todayRecord ? {
        clockInAt: todayRecord.clockInAt,
        clockOutAt: todayRecord.clockOutAt ?? null,
        attendanceStatus: displayAttendanceStatus(todayRecord),
        lateMinutes: todayRecord.lateMinutes ?? 0,
        totalWorkingMinutes: todayRecord.totalWorkingMinutes ?? null,
        totalBreakMinutes: todayRecord.totalBreakMinutes ?? 0,
        open: !todayRecord.clockOutAt,
      } : null,
      activeBreak: activeBreak ? { breakStartAt: activeBreak.breakStartAt } : null,
      openAttendance: openAttendance ? { clockInAt: openAttendance.clockInAt } : null,
    },
    attendanceHistory,
    sessions: enrichedSessions,
    incidents: enrichedIncidents,
    patrolStats: {
      total: sessions.length,
      completed: sessions.filter((s) => s.status === 'COMPLETED').length,
      withIssues: sessions.filter((s) => s.status === 'COMPLETED_WITH_ISSUES').length,
      active: sessions.filter((s) => s.status === 'ACTIVE').length,
      avgRating: guard.rating || 5,
    },
  })
}

// PATCH — assign or unassign a working shift (supervisor/admin only)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPERVISOR')) {
    return NextResponse.json({ error: 'Only supervisors and admins can assign shifts.' }, { status: 403 })
  }
  const { id } = await params
  const guard = await db.guard.findById(id)
  if (!guard) return NextResponse.json({ error: 'Guard not found' }, { status: 404 })

  const body = await req.json().catch(() => ({}))
  const workShiftId = body.workShiftId === null || body.workShiftId === '' ? null : body.workShiftId

  if (workShiftId) {
    const ws = await db.workShift.findById(workShiftId)
    if (!ws) return NextResponse.json({ error: 'Work shift not found' }, { status: 404 })
  }

  const guardUser = await db.user.findById(guard.userId)
  await db.guard.update(id, { workShiftId })

  await audit(req, {
    userId: user.id,
    action: 'GUARD_SHIFT_ASSIGN',
    entity: 'Guard',
    entityId: id,
    details: workShiftId
      ? `Assigned work shift to ${guardUser?.name ?? 'guard'}`
      : `Removed work shift assignment from ${guardUser?.name ?? 'guard'}`,
  })

  return NextResponse.json({ ok: true })
}