import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// PATCH - Update a reference location (admin only)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user || user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 })
  }
  const { id } = await params
  const body = await req.json()

  const existing = await db.location.findById(id)
  if (!existing) {
    return NextResponse.json({ error: 'Location not found.' }, { status: 404 })
  }

  const updates: Record<string, unknown> = {}

  if (body.name !== undefined) {
    if (!String(body.name).trim()) {
      return NextResponse.json({ error: 'Location name is required.' }, { status: 400 })
    }
    // Prevent duplicate names (excluding this location)
    const all = await db.location.findAll()
    if (all.some((l: any) => l.id !== id && String(l.name).toLowerCase() === String(body.name).trim().toLowerCase())) {
      return NextResponse.json({ error: 'A location with this name already exists.' }, { status: 400 })
    }
    updates.name = String(body.name).trim()
  }

  if (body.description !== undefined) {
    updates.description = body.description ? String(body.description).trim() : null
  }

  if (body.lat !== undefined) {
    const la = typeof body.lat === 'string' ? parseFloat(body.lat) : body.lat
    if (typeof la !== 'number' || !Number.isFinite(la) || la < -90 || la > 90) {
      return NextResponse.json({ error: 'Latitude must be a number between -90 and 90.' }, { status: 400 })
    }
    updates.lat = la
  }

  if (body.lng !== undefined) {
    const lo = typeof body.lng === 'string' ? parseFloat(body.lng) : body.lng
    if (typeof lo !== 'number' || !Number.isFinite(lo) || lo < -180 || lo > 180) {
      return NextResponse.json({ error: 'Longitude must be a number between -180 and 180.' }, { status: 400 })
    }
    updates.lng = lo
  }

  await db.location.update(id, updates)

  // Synchronisation: if the location's coordinates changed, cascade the new
  // coordinates to every checkpoint linked to this location, so guard
  // verification always uses the latest saved configuration. Historical
  // verification records keep their own copied coordinates (unchanged).
  let cascaded = 0
  if (updates.lat !== undefined || updates.lng !== undefined) {
    const linked = await db.checkpoint.findMany({ locationId: id })
    for (const cp of linked) {
      const cpUpdates: Record<string, unknown> = {}
      if (updates.lat !== undefined) cpUpdates.lat = updates.lat
      if (updates.lng !== undefined) cpUpdates.lng = updates.lng
      await db.checkpoint.update(cp.id, cpUpdates)
      cascaded++
    }
  }

  await db.auditLog.create({
    data: {
      userId: user.id,
      action: 'LOCATION_UPDATE',
      entity: 'ReferenceLocation',
      entityId: id,
      details: `Updated reference location: ${updates.name || existing.name} (${updates.lat ?? existing.lat}, ${updates.lng ?? existing.lng})${cascaded ? ` — synced ${cascaded} linked checkpoint(s)` : ''}`,
      ip: req.headers.get('x-forwarded-for') || undefined,
    },
  } as any)

  return NextResponse.json({ ok: true, syncedCheckpoints: cascaded })
}

// DELETE - Delete a reference location (admin only)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user || user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 })
  }
  const { id } = await params

  const existing = await db.location.findById(id)
  if (!existing) {
    return NextResponse.json({ error: 'Location not found.' }, { status: 404 })
  }

  // Detach any checkpoints that reference this location so their custom
  // coordinates (already copied onto the checkpoint) remain authoritative.
  const linked = await db.checkpoint.findMany({ locationId: id })
  for (const cp of linked) {
    await db.checkpoint.update(cp.id, { locationId: null })
  }

  await db.location.delete(id)

  await db.auditLog.create({
    data: {
      userId: user.id,
      action: 'LOCATION_DELETE',
      entity: 'ReferenceLocation',
      entityId: id,
      details: `Deleted reference location: ${existing.name}${linked.length ? ` (detached ${linked.length} checkpoint${linked.length > 1 ? 's' : ''})` : ''}`,
      ip: req.headers.get('x-forwarded-for') || undefined,
    },
  } as any)

  return NextResponse.json({ ok: true, detachedCheckpoints: linked.length })
}