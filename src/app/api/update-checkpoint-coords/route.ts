import { NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// UiTM Arau, Perlis — real building coordinates from Google Maps
const UITM_ARAU_LOCATIONS = [
  { name: 'STAR Complex',      lat: 6.452372932186592,  lng: 100.27972980999034 },
  { name: 'Sport Complex',     lat: 6.452128764970089,  lng: 100.27534188745936 },
  { name: 'Library',           lat: 6.450149262121226,  lng: 100.27763238302053 },
  { name: 'Main Hall',         lat: 6.449253022952464,  lng: 100.27726502063335 },
  { name: 'Student Lounge',    lat: 6.449103014966898,  lng: 100.28034592604097 },
  { name: 'Main Gate',         lat: 6.445044066899191,  lng: 100.27454915284638 },
  { name: 'Girls College',     lat: 6.449386126658461,  lng: 100.28397965163278 },
  { name: 'Boys College',      lat: 6.449079774438325,  lng: 100.28170883891276 },
]

// GET /api/update-checkpoint-coords — updates ALL checkpoint coordinates to real UiTM Arau locations
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized — please log in first' }, { status: 401 })
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Admin access only' }, { status: 403 })
  }

  // Fetch all checkpoints
  const checkpoints = await db.checkpoint.findAll()

  const updated = []
  for (let i = 0; i < checkpoints.length; i++) {
    const cp = checkpoints[i]
    // Assign locations in order, cycling through the list if there are more checkpoints than locations
    const loc = UITM_ARAU_LOCATIONS[i % UITM_ARAU_LOCATIONS.length]

    await db.checkpoint.update(cp.id, {
      lat: loc.lat,
      lng: loc.lng,
      radiusM: 50, // 50 meter radius — allows verification from nearby the building
    })

    updated.push({
      code: cp.code,
      oldName: cp.name,
      newName: loc.name,
      lat: loc.lat,
      lng: loc.lng,
      radiusM: 50,
    })
  }

  return NextResponse.json({
    success: true,
    message: `Updated ${updated.length} checkpoints to real UiTM Arau, Perlis locations`,
    locations: UITM_ARAU_LOCATIONS,
    checkpoints: updated,
  })
}