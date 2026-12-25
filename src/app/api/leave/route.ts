import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'
import { klNow, klDateStr, audit, computeDutyStatus } from '@/lib/attendance'

// ─── Guard leave records ─────────────────────────────────────────────────────
// GET    /api/leave?guardId=...  → list (guards see own; supervisors all)
// POST   /api/leave              → create + approve leave (supervisor/admin)
//                                  body: { guardId, startDate, endDate, reason }
// DELETE /api/leave?id=...       → cancel leave (supervisor/admin)
// While an APPROVED leave covers today (and the guard is not on duty), the
// guard's duty status is ON_LEAVE and clock-in is blocked.

function validDateStr(s: any): boolean {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s))
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  const url = new URL(req.url)
  let guardId = url.searchParams.get('guardId')
  if (user.role === 'GUARD') {
    if (guardId && guardId !== user.guardId) {
      return NextResponse.json({ error: 'Guards can only access their own leave records.' }, { status: 403 })
    }
    guardId = user.guardId ?? null
  }

  const leaves = guardId ? await db.leaveRecord.findMany({ guardId }) : await db.leaveRecord.findAll()
  leaves.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  const today = klNow().dateStr
  const enriched = leaves.slice(0, 100).map((l) => ({
    id: l.id,
    guardId: l.guardId,
    guardName: l.guardName,
    startDate: l.startDate,
    endDate: l.endDate,
    reason: l.reason ?? null,
    status: l.status ?? 'APPROVED',
    active: l.status === 'APPROVED' && l.startDate <= today && l.endDate >= today,
  }))
  return NextResponse.json({ leaves: enriched })
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPERVISOR')) {
    return NextResponse.json({ error: 'Only supervisors and admins can approve leave.' }, { status: 403 })
  }
  const body = await req.json().catch(() => ({}))
  const guardId = body.guardId
  if (!guardId) return NextResponse.json({ error: 'Guard is required.' }, { status: 400 })
  const guard = await db.guard.findById(guardId)
  if (!guard) return NextResponse.json({ error: 'Guard not found.' }, { status: 404 })
  const guardUser = await db.user.findById(guard.userId)

  if (!validDateStr(body.startDate) || !validDateStr(body.endDate)) {
    return NextResponse.json({ error: 'Valid start and end dates (YYYY-MM-DD) are required.' }, { status: 400 })
  }
  if (body.endDate < body.startDate) {
    return NextResponse.json({ error: 'End date cannot be before start date.' }, { status: 400 })
  }

  const created = await db.leaveRecord.create({
    guardId,
    guardName: guardUser?.name ?? 'Unknown',
    startDate: body.startDate,
    endDate: body.endDate,
    reason: body.reason ? String(body.reason) : null,
    status: 'APPROVED',
    approvedById: user.id,
  })

  // If the guard is NOT currently on duty and the leave covers today,
  // flip their duty status to ON_LEAVE (login/logout never touches duty status).
  const today = klDateStr(new Date())
  const onDutyNow = await computeDutyStatus(guardId, guard.status)
  if (body.startDate <= today && body.endDate >= today && !onDutyNow.openAttendance) {
    await db.guard.update(guardId, { status: 'ON_LEAVE' })
  }

  await db.notification.create({
    audience: 'SUPERVISOR',
    type: 'ATTENDANCE_LEAVE',
    title: 'Leave Approved',
    message: `${guardUser?.name ?? 'Guard'} is on approved leave ${body.startDate} → ${body.endDate}.`,
    priority: 'NORMAL',
    relatedId: created.id,
    read: false,
  })

  await audit(req, {
    userId: user.id, action: 'LEAVE_APPROVE', entity: 'LeaveRecord', entityId: created.id,
    details: `Approved leave for ${guardUser?.name ?? 'guard'} ${body.startDate} → ${body.endDate}`,
  })

  return NextResponse.json({ leave: created })
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPERVISOR')) {
    return NextResponse.json({ error: 'Only supervisors and admins can cancel leave.' }, { status: 403 })
  }
  const url = new URL(req.url)
  const id = url.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Leave ID is required.' }, { status: 400 })
  const existing = await db.leaveRecord.findById(id)
  if (!existing) return NextResponse.json({ error: 'Leave record not found.' }, { status: 404 })

  await db.leaveRecord.update(id, { status: 'CANCELLED', cancelledAt: new Date() })

  // If the guard's duty field currently says ON_LEAVE, recompute it from
  // attendance data: On Duty if an open attendance session exists, else Off Duty.
  const { openAttendance, activeBreak } = await computeDutyStatus(existing.guardId, existing.status)
  const restored = activeBreak ? 'ON_BREAK' : openAttendance ? 'ON_DUTY' : 'OFF_DUTY'
  await db.guard.update(existing.guardId, { status: restored })

  await audit(req, {
    userId: user.id, action: 'LEAVE_CANCEL', entity: 'LeaveRecord', entityId: id,
    details: `Cancelled leave for ${existing.guardName ?? 'guard'} ${existing.startDate} → ${existing.endDate}`,
  })
  return NextResponse.json({ ok: true })
}