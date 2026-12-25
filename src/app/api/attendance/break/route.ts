import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'
import { getOpenAttendance, getActiveBreak, getActivePatrol, audit } from '@/lib/attendance'

// POST /api/attendance/break — start or end a break.
//   body: { action: 'start' | 'end' }
// Rules enforced server-side (never trust frontend state):
//   start → open attendance required, no active patrol, no active break
//   end   → active break required
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const action = body.action === 'end' ? 'end' : 'start'
  // Only a real guard account can manage its own breaks.
  if (user.role !== 'GUARD' || !user.guardId) {
    return NextResponse.json({ error: 'Only guard accounts can record attendance for themselves.' }, { status: 403 })
  }
  const guardId = user.guardId

  const rec = await getOpenAttendance(guardId)
  const activeBreak = await getActiveBreak(guardId)
  const now = new Date()

  // ─── START BREAK ─────────────────────────────────────────────────────────
  if (action === 'start') {
    if (!rec) {
      return NextResponse.json({ error: 'You must clock in before taking a break.' }, { status: 409 })
    }
    if (activeBreak) {
      return NextResponse.json({ error: 'You already have an active break.' }, { status: 409 })
    }
    const activePatrol = await getActivePatrol(guardId)
    if (activePatrol) {
      return NextResponse.json({ error: 'Cannot start a break while an active patrol is running. Finish the patrol first.' }, { status: 409 })
    }

    await db.attendanceBreak.create({
      attendanceId: rec.id,
      guardId,
      breakStartAt: now,
      breakEndAt: null,
      breakDurationMinutes: null,
    })

    // Duty status → ON_BREAK
    await db.attendanceRecord.update(rec.id, { dutyStatus: 'ON_BREAK' })
    await db.guard.update(guardId, { status: 'ON_BREAK' })

    await audit(req, {
      userId: user.id,
      action: 'ATTENDANCE_BREAK_START',
      entity: 'AttendanceRecord',
      entityId: rec.id,
      details: 'Break started',
    })

    return NextResponse.json({ break: { breakStartAt: now.toISOString() }, dutyStatus: 'ON_BREAK' })
  }

  // ─── END BREAK ───────────────────────────────────────────────────────────
  if (!activeBreak) {
    return NextResponse.json({ error: 'No active break found.' }, { status: 409 })
  }
  if (activeBreak.breakEndAt) {
    return NextResponse.json({ error: 'Break is already ended.' }, { status: 409 })
  }

  const breakDurationMinutes = Math.max(1, Math.round((now.getTime() - new Date(activeBreak.breakStartAt).getTime()) / 60000))
  await db.attendanceBreak.update(activeBreak.id, {
    breakEndAt: now,
    breakDurationMinutes,
  })

  // Roll the break total onto the attendance session and return to ON_DUTY
  if (rec) {
    const totalBreakMinutes = (rec.totalBreakMinutes ?? 0) + breakDurationMinutes
    await db.attendanceRecord.update(rec.id, { dutyStatus: 'ON_DUTY', totalBreakMinutes })
  }
  await db.guard.update(guardId, { status: 'ON_DUTY' })

  await audit(req, {
    userId: user.id,
    action: 'ATTENDANCE_BREAK_END',
    entity: 'AttendanceRecord',
    entityId: activeBreak.attendanceId,
    details: `Break ended — ${breakDurationMinutes} min`,
  })

  return NextResponse.json({ break: { breakEndAt: now.toISOString(), breakDurationMinutes }, dutyStatus: 'ON_DUTY' })
}