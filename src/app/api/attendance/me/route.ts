import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'
import {
  klNow, computeDutyStatus, computePatrolStatus, displayAttendanceStatus,
  isOpenOverdue, getGuardInfo, resolveGuardWorkShift, getActiveLeave,
  resolveShiftInstance, shiftAppliesToday,
} from '@/lib/attendance'

// GET /api/attendance/me — the signed-in guard's attendance dashboard data:
//   duty status, assigned shift info (name + resolved start/end for today),
//   today's open attendance + active break + approved leave + recent history.
export async function GET(_req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  if (!user.guardId) return NextResponse.json({ error: 'Guard account required.' }, { status: 403 })

  const guardId = user.guardId
  const info = await getGuardInfo(guardId)
  if (!info) return NextResponse.json({ error: 'Guard not found.' }, { status: 404 })
  const { guard } = info

  const { dateStr } = klNow()

  // ── Duty status (from attendance/leave data — never from login state)
  const { dutyStatus, openAttendance, activeBreak, activeLeave } = await computeDutyStatus(guardId, guard.status)

  // ── Patrol status (independent: derived from patrol sessions only)
  const sessions = await db.patrolSession.findMany({ guardId })
  const patrolStatus = computePatrolStatus(sessions)

  // ── Assigned working shift (resolved for today incl. overnight wrap)
  const workShift = await resolveGuardWorkShift(guard)
  let shiftInfo: {
    id: string; name: string; startTime: string; endTime: string; isOvernight: boolean
    todayStart: string | null; todayEnd: string | null; appliesToday: boolean
  } | null = null
  if (workShift) {
    const { dayShort } = klNow()
    const { start, end, isOvernight } = resolveShiftInstance(workShift)
    shiftInfo = {
      id: workShift.id,
      name: workShift.name,
      startTime: workShift.startTime,
      endTime: workShift.endTime,
      isOvernight,
      todayStart: start.toISOString(),
      todayEnd: end.toISOString(),
      appliesToday: shiftAppliesToday(workShift, dayShort),
    }
  }

  // ── Today's record (open or closed)
  const myRecords = await db.attendanceRecord.findMany({ guardId })
  myRecords.sort((a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime())
  const todayRecord = myRecords.find((r) => r.attendanceDate === dateStr) ?? null

  // ── History (last 30 sessions)
  const history = myRecords.slice(0, 30).map((r) => ({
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
  }))

  return NextResponse.json({
    dutyStatus,
    patrolStatus,
    shiftInfo,
    today: todayRecord ? {
      id: todayRecord.id,
      clockInAt: todayRecord.clockInAt,
      clockOutAt: todayRecord.clockOutAt ?? null,
      attendanceStatus: displayAttendanceStatus(todayRecord),
      lateMinutes: todayRecord.lateMinutes ?? 0,
      totalBreakMinutes: todayRecord.totalBreakMinutes ?? 0,
    } : null,
    activeBreak: activeBreak ? {
      breakStartAt: activeBreak.breakStartAt,
    } : null,
    activeLeave: activeLeave ? {
      startDate: activeLeave.startDate,
      endDate: activeLeave.endDate,
      reason: activeLeave.reason ?? null,
    } : null,
    history,
  })
}