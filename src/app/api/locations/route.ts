import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// Default UiTM Arau reference locations — seeded once into the `locations`
// collection so the dropdown is never empty on first run. After seeding,
// locations are managed entirely through the Checkpoints page UI.
export const DEFAULT_LOCATIONS = [
  { name: 'STAR Complex', lat: 6.452373, lng: 100.279730, description: 'STAR administrative & academic complex' },
  { name: 'Sport Complex', lat: 6.452129, lng: 100.275342, description: 'Sports hall, fields and gym' },
  { name: 'Library', lat: 6.450149, lng: 100.277632, description: 'Perpustakaan Tun Abdul Razak' },
  { name: 'Main Hall', lat: 6.449253, lng: 100.277265, description: 'Dewan Besar / main assembly hall' },
  { name: 'Student Lounge', lat: 6.449103, lng: 100.280346, description: 'Student activity lounge' },
  { name: 'Main Gate', lat: 6.445044, lng: 100.274549, description: 'Main entrance & guard post' },
  { name: 'Girls College', lat: 6.449386, lng: 100.283980, description: 'Female student residential college' },
  { name: 'Boys College', lat: 6.449080, lng: 100.281709, description: 'Male student residential college' },
]

function validateCoords(lat: any, lng: any): string | null {
  const la = typeof lat === 'string' ? parseFloat(lat) : lat
  const lo = typeof lng === 'string' ? parseFloat(lng) : lng
  if (typeof la !== 'number' || !Number.isFinite(la) || la < -90 || la > 90) return 'Latitude must be a number between -90 and 90.'
  if (typeof lo !== 'number' || !Number.isFinite(lo) || lo < -180 || lo > 180) return 'Longitude must be a number between -180 and 180.'
  return null
}

// GET - List all reference locations. Seeds defaults on first call.
export async function GET() {
  let locations = await db.location.findAll()

  // First run: seed the default UiTM Arau locations so the system is usable
  if (locations.length === 0) {
    for (const loc of DEFAULT_LOCATIONS) {
      await db.location.create({ ...loc })
    }
    locations = await db.location.findAll()
  }

  const result = locations
    .map((l: any) => ({
      id: l.id,
      name: l.name,
      description: l.description || null,
      lat: l.lat,
      lng: l.lng,
      createdAt: l.createdAt || null,
      updatedAt: l.updatedAt || null,
    }))
    .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)))

  return NextResponse.json({ locations: result })
}

// POST - Create a reference location (admin only)
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user || user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 })
  }
  const body = await req.json()

  if (!body.name || !String(body.name).trim()) {
    return NextResponse.json({ error: 'Location name is required.' }, { status: 400 })
  }
  const coordError = validateCoords(body.lat, body.lng)
  if (coordError) {
    return NextResponse.json({ error: coordError }, { status: 400 })
  }

  // Prevent duplicate names
  const existing = await db.location.findAll()
  if (existing.some((l: any) => String(l.name).toLowerCase() === String(body.name).trim().toLowerCase())) {
    return NextResponse.json({ error: 'A location with this name already exists.' }, { status: 400 })
  }

  const location = await db.location.create({
    name: String(body.name).trim(),
    description: body.description ? String(body.description).trim() : null,
    lat: typeof body.lat === 'string' ? parseFloat(body.lat) : body.lat,
    lng: typeof body.lng === 'string' ? parseFloat(body.lng) : body.lng,
  })

  await db.auditLog.create({
    data: {
      userId: user.id,
      action: 'LOCATION_CREATE',
      entity: 'ReferenceLocation',
      entityId: location.id,
      details: `Created reference location: ${location.name} (${location.lat}, ${location.lng})`,
      ip: req.headers.get('x-forwarded-for') || undefined,
    },
  } as any)

  return NextResponse.json({ location })
}