import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// ─── PATCH /api/schedules/[id] — update a schedule ──────────────────────────
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'ADMIN' && user.role !== 'SUPERVISOR') {
    return NextResponse.json({ error: 'Forbidden — admin or supervisor access only' }, { status: 403 })
  }

  const { id } = await params
  const existing = await db.patrolSchedule.findById(id)
  if (!existing) {
    return NextResponse.json({ error: 'Schedule not found' }, { status: 404 })
  }

  const body = await req.json()

  const update: Record<string, unknown> = {}
  if (body.name !== undefined) update.name = body.name
  if (body.guardId !== undefined) update.guardId = body.guardId || null
  if (body.date !== undefined) update.date = new Date(body.date)
  if (body.startTime !== undefined) update.startTime = new Date(body.startTime)
  if (body.endTime !== undefined) update.endTime = new Date(body.endTime)
  if (body.priority !== undefined) update.priority = body.priority
  if (body.instructions !== undefined) update.instructions = body.instructions || null
  if (body.status !== undefined) update.status = body.status

  const updated = await db.patrolSchedule.update(id, update)

  await db.auditLog.create({
    userId: user.id,
    action: 'SCHEDULE_UPDATE',
    entity: 'PatrolSchedule',
    entityId: id,
    details: `Updated schedule "${existing.name}" — fields: ${Object.keys(update).join(', ')}`,
    ip: req.headers.get('x-forwarded-for') || undefined,
  })

  return NextResponse.json({ schedule: updated })
}

// ─── DELETE /api/schedules/[id] — delete a schedule ─────────────────────────
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'ADMIN' && user.role !== 'SUPERVISOR') {
    return NextResponse.json({ error: 'Forbidden — admin or supervisor access only' }, { status: 403 })
  }

  const { id } = await params
  const existing = await db.patrolSchedule.findById(id)
  if (!existing) {
    return NextResponse.json({ error: 'Schedule not found' }, { status: 404 })
  }

  if (existing.status === 'IN_PROGRESS') {
    return NextResponse.json({ error: 'Cannot delete a schedule with an active patrol. End the patrol first.' }, { status: 400 })
  }

  await db.patrolSchedule.delete(id)

  await db.auditLog.create({
    userId: user.id,
    action: 'SCHEDULE_DELETE',
    entity: 'PatrolSchedule',
    entityId: id,
    details: `Deleted schedule "${existing.name}"`,
    ip: req.headers.get('x-forwarded-for') || undefined,
  })

  return NextResponse.json({ success: true })
}