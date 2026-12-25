import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const routeId = searchParams.get('routeId')
  const checkpoints = routeId ? await db.checkpoint.findMany({ routeId }) : await db.checkpoint.findAll()
  const result = []
  for (const c of checkpoints) {
    const route = await db.patrolRoute.findById(c.routeId)
    result.push({
      id: c.id,
      code: c.code,
      name: c.name,
      routeId: c.routeId,
      routeName: route?.name || 'Unknown',
      lat: c.lat,
      lng: c.lng,
      radiusM: c.radiusM || 20,
      sequence: c.sequence,
      expectedWindowMin: c.expectedWindowMin || 15,
      description: c.description || null,
    })
  }
  result.sort((a, b) => (a.sequence || 0) - (b.sequence || 0))
  return NextResponse.json({ checkpoints: result })
}

// POST - Create a new checkpoint (admin only)
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user || user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 })
  }
  const body = await req.json()

  // Every checkpoint carries its own GPS coordinates — validate them.
  const lat = typeof body.lat === 'string' ? parseFloat(body.lat) : body.lat
  const lng = typeof body.lng === 'string' ? parseFloat(body.lng) : body.lng
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return NextResponse.json({ error: 'Latitude must be a number between -90 and 90.' }, { status: 400 })
  }
  if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return NextResponse.json({ error: 'Longitude must be a number between -180 and 180.' }, { status: 400 })
  }
  const radiusM = typeof body.radiusM === 'string' ? parseFloat(body.radiusM) : body.radiusM
  if (typeof radiusM !== 'number' || !Number.isFinite(radiusM) || radiusM <= 0) {
    return NextResponse.json({ error: 'Verification radius must be a positive number.' }, { status: 400 })
  }

  // Get the current max sequence for this route
  const existing = await db.checkpoint.findMany({ routeId: body.routeId })
  const maxSeq = Math.max(...existing.map((c: any) => c.sequence || 0), 0)

  const checkpoint = await db.checkpoint.create({
    code: body.code,
    name: body.name,
    routeId: body.routeId,
    lat,
    lng,
    radiusM,
    sequence: body.sequence || maxSeq + 1,
    expectedWindowMin: body.expectedWindowMin || 15,
    description: body.description || null,
  })

  await db.auditLog.create({
    data: {
      userId: user.id,
      action: 'CHECKPOINT_CREATE',
      entity: 'Checkpoint',
      entityId: checkpoint.id,
      details: `Created checkpoint ${body.code} (${body.name}) at ${lat}, ${lng} (radius ${radiusM}m)`,
      ip: req.headers.get('x-forwarded-for') || undefined,
    },
  } as any)

  return NextResponse.json({ checkpoint })
}