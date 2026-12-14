import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

const SETTING_KEY = 'schedule.names'
const DEFAULT_NAMES = [
  'Night Patrol – Block A',
  'Night Patrol – Block B',
  'Night Patrol – Perimeter',
  'Day Patrol – Block A',
  'Day Patrol – Block B',
  'Day Patrol – Perimeter',
  'Morning Sweep – Building A',
  'Morning Sweep – Building B',
  'Evening Patrol – Perimeter',
  'Weekend Patrol – All Areas',
]

async function getNames(): Promise<string[]> {
  const setting = await db.systemSetting.findOne('key', SETTING_KEY)
  if (!setting) {
    await db.systemSetting.create({
      key: SETTING_KEY,
      value: JSON.stringify(DEFAULT_NAMES),
    })
    return DEFAULT_NAMES
  }
  try {
    const parsed = JSON.parse(setting.value)
    if (Array.isArray(parsed)) return parsed
    return DEFAULT_NAMES
  } catch {
    return DEFAULT_NAMES
  }
}

async function saveNames(names: string[]) {
  const existing = await db.systemSetting.findOne('key', SETTING_KEY)
  if (existing) {
    await db.systemSetting.update(existing.id, {
      value: JSON.stringify(names),
    })
  } else {
    await db.systemSetting.create({
      key: SETTING_KEY,
      value: JSON.stringify(names),
    })
  }
}

export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const names = await getNames()
  return NextResponse.json({ names })
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — admin access only' }, { status: 403 })
  }

  const body = await req.json()
  const name = String(body.name || '').trim()

  if (!name) return NextResponse.json({ error: 'Name is required' }, { status: 400 })

  const names = await getNames()
  if (names.includes(name)) {
    return NextResponse.json({ error: 'This schedule name already exists' }, { status: 400 })
  }

  names.push(name)
  await saveNames(names)

  return NextResponse.json({ names, added: name })
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — admin access only' }, { status: 403 })
  }

  const { searchParams } = new URL(req.url)
  const name = searchParams.get('name')

  if (!name) return NextResponse.json({ error: 'Name parameter is required' }, { status: 400 })

  let names = await getNames()
  names = names.filter((n) => n !== name)
  await saveNames(names)

  return NextResponse.json({ names, removed: name })
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — admin access only' }, { status: 403 })
  }

  const body = await req.json()
  const oldName = String(body.oldName || '').trim()
  const newName = String(body.newName || '').trim()

  if (!oldName || !newName) {
    return NextResponse.json({ error: 'Both oldName and newName are required' }, { status: 400 })
  }

  let names = await getNames()
  const idx = names.indexOf(oldName)
  if (idx === -1) return NextResponse.json({ error: 'Schedule name not found' }, { status: 404 })
  if (names.includes(newName) && oldName !== newName) {
    return NextResponse.json({ error: 'This name already exists' }, { status: 400 })
  }

  names[idx] = newName
  await saveNames(names)

  // Update existing schedules that use the old name
  try {
    const schedules = await db.patrolSchedule.findAll()
    for (const s of schedules) {
      if (s.name === oldName) {
        await db.patrolSchedule.update(s.id, { name: newName })
      }
    }
  } catch (e) {
    console.error('[schedule-names] Failed to update schedules:', e)
  }

  return NextResponse.json({ names, renamed: { from: oldName, to: newName } })
}