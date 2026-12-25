import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'
import { getOpenAttendance, getActiveBreak, getActivePatrol, audit } from '@/lib/attendance'

// POST /api/attendance/clock-out — guard manually clocks out and closes the
// attendance session. Blocked while a patrol or break is still running.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  // Only a real guard account can clock itself out.
  if (user.role !== 'GUARD' || !user.guardId) {
    return NextResponse.json({ error: 'Only guard accounts can record attendance for themselves.' }, { status: 403 })
  }
  const guardId = user.guardId

  // ── Validation 1: an open attendance session must exist
  const rec = await getOpenAttendance(guardId)
  if (!rec) {
    return NextResponse.json({ error: 'No open attendance session found. You are already off duty.' }, { status: 409 })
  }
  if (rec.clockOutAt) {
    return NextResponse.json({ error: 'Attendance session is already closed.' }, { status: 409 })
  }

  // ── Validation 2: cannot clock out during an active patrol
  const activePatrol = await getActivePatrol(guardId)
  if (activePatrol) {
    return NextResponse.json({ error: 'Cannot clock out while an active patrol is running. End the patrol first.' }, { status: 409 })
  }

  // ── Validation 3: cannot clock out while on break — end the break first
  const activeBreak = await getActiveBreak(guardId)
  if (activeBreak && !activeBreak.breakEndAt) {
    return NextResponse.json({ error: 'You are on a break. End the break before clocking out.' }, { status: 409 })
  }

  const now = new Date()
  const totalBreakMinutes = rec.totalBreakMinutes ?? 0
  const workedMs = now.getTime() - new Date(rec.clockInAt).getTime()
  const totalWorkingMinutes = Math.max(0, Math.round(workedMs / 60000) - totalBreakMinutes)

  await db.attendanceRecord.update(rec.id, {
    clockOutAt: now,
    status: 'CLOSED',
    dutyStatus: 'OFF_DUTY',
    totalWorkingMinutes,
    totalBreakMinutes,
  })

  // Duty status → OFF_DUTY (patrol completion never changes duty status)
  await db.guard.update(guardId, { status: 'OFF_DUTY' })

  await audit(req, {
    userId: user.id,
    action: 'ATTENDANCE_CLOCK_OUT',
    entity: 'AttendanceRecord',
    entityId: rec.id,
    details: `Clocked out — worked ${totalWorkingMinutes} min (break ${totalBreakMinutes} min)`,
  })

  return NextResponse.json({
    attendance: {
      id: rec.id,
      clockOutAt: now.toISOString(),
      totalWorkingMinutes,
      totalBreakMinutes,
      attendanceStatus: rec.attendanceStatus,
    },
    dutyStatus: 'OFF_DUTY',
  })
}