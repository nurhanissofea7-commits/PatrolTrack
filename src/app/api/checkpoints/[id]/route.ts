import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// PATCH - Update checkpoint (admin only)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user || user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 })
  }
  const { id } = await params
  const body = await req.json()

  // Build update object — only include fields that were provided
  const update: Record<string, unknown> = {
    code: body.code,
    name: body.name,
    description: body.description || null,
  }

  // GPS coordinates (lat/lng/radiusM) — only update if provided
  if (body.lat !== undefined && body.lat !== null) update.lat = Number(body.lat)
  if (body.lng !== undefined && body.lng !== null) update.lng = Number(body.lng)
  if (body.radiusM !== undefined && body.radiusM !== null) update.radiusM = Number(body.radiusM)

  await db.checkpoint.update(id, update)

  await db.auditLog.create({
    data: {
      userId: user.id,
      action: 'CHECKPOINT_UPDATE',
      entity: 'Checkpoint',
      entityId: id,
      details: `Updated checkpoint: ${body.code} (${body.name})`,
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