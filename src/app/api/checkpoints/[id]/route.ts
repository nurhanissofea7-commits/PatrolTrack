import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// PATCH - Update checkpoint code/name/GPS configuration (admin only)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user || user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 })
  }
  const { id } = await params
  const body = await req.json()

  await db.checkpoint.update(id, {
    code: body.code,
    name: body.name,
    description: body.description || null,
  })

  // Persist GPS configuration when provided (coordinates, radius). The update
  // is an edit of the SAME checkpoint record — no duplicate is created, and
  // verification always reads the checkpoint record so changes take effect
  // immediately for new verifications. Historical verification records keep
  // their own captured coordinates and are never overwritten.
  const gpsUpdates: Record<string, unknown> = {}
  if (body.lat !== undefined && body.lat !== null) {
    const la = typeof body.lat === 'string' ? parseFloat(body.lat) : body.lat
    if (typeof la !== 'number' || !Number.isFinite(la) || la < -90 || la > 90) {
      return NextResponse.json({ error: 'Latitude must be a number between -90 and 90.' }, { status: 400 })
    }
    gpsUpdates.lat = la
  }
  if (body.lng !== undefined && body.lng !== null) {
    const lo = typeof body.lng === 'string' ? parseFloat(body.lng) : body.lng
    if (typeof lo !== 'number' || !Number.isFinite(lo) || lo < -180 || lo > 180) {
      return NextResponse.json({ error: 'Longitude must be a number between -180 and 180.' }, { status: 400 })
    }
    gpsUpdates.lng = lo
  }
  if (body.radiusM !== undefined && body.radiusM !== null) {
    const ra = typeof body.radiusM === 'string' ? parseFloat(body.radiusM) : body.radiusM
    if (typeof ra !== 'number' || !Number.isFinite(ra) || ra <= 0) {
      return NextResponse.json({ error: 'Verification radius must be a positive number.' }, { status: 400 })
    }
    gpsUpdates.radiusM = ra
  }
  if (Object.keys(gpsUpdates).length > 0) {
    await db.checkpoint.update(id, gpsUpdates)
  }

  await db.auditLog.create({
    data: {
      userId: user.id,
      action: 'CHECKPOINT_UPDATE',
      entity: 'Checkpoint',
      entityId: id,
      details: `Updated checkpoint: ${body.code} (${body.name})${Object.keys(gpsUpdates).length ? ` + GPS config (${Object.keys(gpsUpdates).join(', ')})` : ''}`,
      ip: req.headers.get('x-forwarded-for') || undefined,
    },
  } as any)

  return NextResponse.json({ ok: true })
}

// DELETE - Delete checkpoint (admin only)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user || user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 })
  }
  const { id } = await params

  const checkpoint = await db.checkpoint.findById(id)
  await db.checkpoint.delete(id)

  await db.auditLog.create({
    data: {
      userId: user.id,
      action: 'CHECKPOINT_DELETE',
      entity: 'Checkpoint',
      entityId: id,
      details: `Deleted checkpoint: ${checkpoint?.code || id}`,
      ip: req.headers.get('x-forwarded-for') || undefined,
    },
  } as any)

  return NextResponse.json({ ok: true })
}