import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'
import {
  klNow, resolveShiftInstance, shiftAppliesToday, computeLateMinutes,
  getAttendanceSettings, getActivePatrol, getActiveLeave, getGuardInfo,
  resolveGuardWorkShift, audit,
} from '@/lib/attendance'

// POST /api/attendance/clock-in — guard manually clocks in.
// Uses a Firestore transaction so two simultaneous requests can never create
// duplicate open attendance sessions for the same guard.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  // Only a real guard account can clock itself in — the authenticated user's
  // guard record IS the record owner (supervisors can never clock in for guards).
  if (user.role !== 'GUARD' || !user.guardId) {
    return NextResponse.json({ error: 'Only guard accounts can record attendance for themselves.' }, { status: 403 })
  }
  const guardId = user.guardId

  const info = await getGuardInfo(guardId)
  if (!info) return NextResponse.json({ error: 'Guard not found.' }, { status: 404 })
  const { guard, user: guardUser } = info

  // ── Validation 1: no active patrol (patrol start is blocked while off duty,
  // so a running patrol without attendance shouldn't happen — reject for safety).
  const activePatrol = await getActivePatrol(guardId)
  if (activePatrol) {
    return NextResponse.json({ error: 'Cannot clock in while an active patrol is running.' }, { status: 409 })
  }

  // ── Validation 2: no already-open attendance session
  const existing = await db.attendanceRecord.findMany({ guardId, status: 'OPEN' })
  if (existing.length > 0) {
    return NextResponse.json({ error: 'You already have an open attendance session.', attendanceId: existing[0].id }, { status: 409 })
  }

  // ── Validation 3: approved leave covering today blocks clock-in
  const now = new Date()
  const { dateStr, dayShort } = klNow()
  const activeLeave = await getActiveLeave(guardId, dateStr)
  if (activeLeave) {
    return NextResponse.json({ error: `You are on approved leave (${activeLeave.reason || 'leave'}) until ${activeLeave.endDate}. Clock-in is disabled.` }, { status: 409 })
  }

  // ── Resolve assigned working shift
  const workShift = await resolveGuardWorkShift(guard)
  const { graceMinutes } = await getAttendanceSettings()

  let shiftId: string | null = null
  let shiftName: string = workShift?.name ?? (guard.shift ? `${String(guard.shift).charAt(0)}${String(guard.shift).slice(1).toLowerCase()} Shift` : 'Unassigned Shift')
  let shiftStartTime: string | null = null
  let shiftEndTime: string | null = null
  let lateMinutes = 0
  let attendanceStatus: 'PRESENT' | 'LATE' = 'PRESENT'
  let appliesToday = true
  let inst: { start: Date; end: Date; isOvernight: boolean } | null = null

  if (workShift) {
    appliesToday = shiftAppliesToday(workShift, dayShort)
    inst = resolveShiftInstance(workShift, now)
    shiftId = workShift.id
    shiftStartTime = workShift.startTime
    shiftEndTime = workShift.endTime
    lateMinutes = computeLateMinutes(now, inst.start, graceMinutes)
    attendanceStatus = lateMinutes > 0 ? 'LATE' : 'PRESENT'
    if (!appliesToday) {
      // Clock-in on a non-shift day is still recorded (extra duty),
      // but never flagged late since no shift applies.
      lateMinutes = 0
      attendanceStatus = 'PRESENT'
    }
  }

  // ── Firestore transaction: create the attendance record atomically.
  const firestore = db._firestore as FirebaseFirestore.Firestore
  const newId = db._generateId()
  try {
    await firestore.runTransaction(async (txn) => {
      // Re-check inside the transaction that no open session appeared
      // between the pre-check above and now (race-safe).
      const openSnap = await txn.get(
        firestore.collection('attendanceRecords').where('guardId', '==', guardId).where('status', '==', 'OPEN').limit(1),
      )
      if (!openSnap.empty) {
        throw new Error('DUPLICATE_SESSION')
      }
      txn.set(firestore.collection('attendanceRecords').doc(newId), {
        guardId,
        guardUserId: guard.userId,
        guardName: guardUser?.name ?? 'Unknown',
        employeeId: guard.employeeId ?? null,
        shiftId,
        shiftName,
        shiftStartTime,
        shiftEndTime,
        attendanceDate: dateStr,
        clockInAt: now,
        clockOutAt: null,
        status: 'OPEN',
        attendanceStatus,
        lateMinutes,
        dutyStatus: 'ON_DUTY',
        totalWorkingMinutes: null,
        totalBreakMinutes: 0,
        shiftStartAt: inst ? inst.start : null,
        shiftEndAt: inst ? inst.end : null,
        createdAt: now,
        updatedAt: now,
      })
    })
  } catch (e: any) {
    if (e?.message === 'DUPLICATE_SESSION') {
      return NextResponse.json({ error: 'You already have an open attendance session.' }, { status: 409 })
    }
    return NextResponse.json({ error: 'Failed to record attendance. Please try again.' }, { status: 500 })
  }

  // ── Duty status → ON_DUTY (login never changes duty status; only this action)
  await db.guard.update(guardId, { status: 'ON_DUTY', isOnline: true })

  // ── Audit log
  await audit(req, {
    userId: user.id,
    action: 'ATTENDANCE_CLOCK_IN',
    entity: 'AttendanceRecord',
    entityId: newId,
    details: `Clocked in${workShift ? ` for ${shiftName} shift` : ''}${attendanceStatus === 'LATE' ? ` — ${lateMinutes} min late` : ' — on time'}`,
  })

  // ── Notifications: supervisor is informed on late attendance
  if (attendanceStatus === 'LATE') {
    await db.notification.create({
      audience: 'SUPERVISOR',
      type: 'ATTENDANCE_LATE',
      title: 'Late Clock-In Detected',
      message: `${guardUser?.name ?? 'Guard'} clocked in ${lateMinutes} minutes late for the ${shiftName} shift.`,
      priority: 'HIGH',
      relatedId: newId,
      read: false,
    })
  }

  return NextResponse.json({
    attendance: { id: newId, clockInAt: now.toISOString(), attendanceStatus, lateMinutes, shiftName, shiftStartTime, shiftEndTime },
    dutyStatus: 'ON_DUTY',
  })
}