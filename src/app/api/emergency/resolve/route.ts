import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'
import { getOpenAttendance, getActiveBreak } from '@/lib/attendance'

// POST /api/emergency/resolve — resolve an active SOS emergency
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  const body = await req.json().catch(() => ({}))

  let guardId = body.guardId ?? user.guardId ?? null
  if (!guardId) {
    return NextResponse.json({ error: 'Guard ID is required.' }, { status: 400 })
  }

  const guard = await db.guard.findById(guardId)
  if (!guard) {
    return NextResponse.json({ error: 'Guard not found.' }, { status: 404 })
  }

  // Find the active emergency alert for this guard
  const alerts = await db.emergencyAlert.findMany({ guardId, status: 'ACTIVE' })
  const activeAlert = alerts[0]

  // Resolve the alert if found
  if (activeAlert) {
    await db.emergencyAlert.update(activeAlert.id, {
      status: 'RESOLVED',
      resolvedAt: new Date(),
    })
  }

  // Restore the guard's DUTY status from attendance data (login state is
  // never used): On Duty if an open attendance session exists, else Off Duty.
  const openAttendance = await getOpenAttendance(guardId)
  const activeBreak = openAttendance ? await getActiveBreak(guardId) : null
  const newStatus = activeBreak ? 'ON_BREAK' : openAttendance ? 'ON_DUTY' : 'OFF_DUTY'

  await db.guard.update(guardId, { status: newStatus })

  const guardUser = await db.user.findById(guard.userId)

  await db.auditLog.create({
    userId: user.id,
    action: 'SOS_RESOLVED',
    entity: 'EmergencyAlert',
    entityId: activeAlert?.id ?? null,
    details: `Emergency resolved for ${guardUser?.name ?? 'guard'} — status restored to ${newStatus}`,
    ip: req.headers.get('x-forwarded-for') || undefined,
    deviceInfo: req.headers.get('user-agent') || undefined,
  } as any)

  await db.notification.create({
    audience: 'SUPERVISOR',
    type: 'ANNOUNCEMENT',
    title: 'Emergency Resolved',
    message: `${guardUser?.name ?? 'Guard'} is safe. Emergency status has been cleared.`,
    priority: 'NORMAL',
    relatedId: activeAlert?.id ?? null,
    read: false,
  })

  return NextResponse.json({ ok: true, newStatus })
}