import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'
import { hhmmToMinutes } from '@/lib/attendance'
import { audit } from '@/lib/attendance'

// ─── Work shift definitions (the guard's WORKING shift — not patrol schedule) ──
// GET    /api/shifts              → list (all roles: guards need their shift info)
// POST   /api/shifts              → create  (supervisor/admin)
// PATCH  /api/shifts              → update  (supervisor/admin)  body: { id, ...fields }
// DELETE /api/shifts?id=...       → delete  (supervisor/admin)
// Shift shape: { name, startTime "HH:mm", endTime "HH:mm", days "ALL"|"MON,TUE,..." }
// Overnight shifts (endTime <= startTime, e.g. 20:00 → 08:00) are supported.

const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']

function isSupervisor(user: any): boolean {
  return !!user && (user.role === 'ADMIN' || user.role === 'SUPERVISOR')
}

async function requireSupervisor() {
  const user = await getCurrentUser()
  if (!user || !isSupervisor(user)) return null
  return user
}

function validateShift(body: any): { error?: string; data?: any } {
  const name = String(body.name ?? '').trim()
  const startTime = String(body.startTime ?? '').trim()
  const endTime = String(body.endTime ?? '').trim()
  if (!name) return { error: 'Shift name is required.' }
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
    return { error: 'Start and end times must be in HH:mm format.' }
  }
  if (hhmmToMinutes(startTime) === hhmmToMinutes(endTime)) {
    return { error: 'Start and end times cannot be identical.' }
  }
  let days = String(body.days ?? 'ALL').toUpperCase()
  if (days !== 'ALL') {
    const list = days.split(',').map((d: string) => d.trim()).filter((d: string) => DAYS.includes(d))
    if (list.length === 0) return { error: 'Invalid days selection.' }
    days = [...new Set(list)].join(',')
  }
  return { data: { name, startTime, endTime, days } }
}

export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  const shifts = await db.workShift.findAll()
  shifts.sort((a, b) => hhmmToMinutes(a.startTime) - hhmmToMinutes(b.startTime))

  // For each shift: how many guards are assigned + overnight flag
  const guards = await db.guard.findAll()
  const enriched = shifts.map((s) => ({
    id: s.id,
    name: s.name,
    startTime: s.startTime,
    endTime: s.endTime,
    days: s.days ?? 'ALL',
    isOvernight: hhmmToMinutes(s.endTime) <= hhmmToMinutes(s.startTime),
    assignedGuards: guards.filter((g) => g.workShiftId === s.id).length,
  }))
  return NextResponse.json({ shifts: enriched })
}

export async function POST(req: NextRequest) {
  const user = await requireSupervisor()
  if (!user) {
    return NextResponse.json({ error: 'Only supervisors and admins can manage work shifts.' }, { status: 403 })
  }
  const body = await req.json().catch(() => ({}))
  const { error, data } = validateShift(body)
  if (error || !data) return NextResponse.json({ error: error ?? 'Invalid shift.' }, { status: 400 })

  const created = await db.workShift.create(data)
  await audit(req, {
    userId: user.id, action: 'WORK_SHIFT_CREATE', entity: 'WorkShift', entityId: created.id,
    details: `Created work shift "${data.name}" ${data.startTime}–${data.endTime} (${data.days})`,
  })
  return NextResponse.json({ shift: created })
}

export async function PATCH(req: NextRequest) {
  const user = await requireSupervisor()
  if (!user) {
    return NextResponse.json({ error: 'Only supervisors and admins can manage work shifts.' }, { status: 403 })
  }
  const body = await req.json().catch(() => ({}))
  const id = body.id
  if (!id) return NextResponse.json({ error: 'Shift ID is required.' }, { status: 400 })
  const existing = await db.workShift.findById(id)
  if (!existing) return NextResponse.json({ error: 'Shift not found.' }, { status: 404 })

  const { error, data } = validateShift({ ...existing, ...body })
  if (error || !data) return NextResponse.json({ error: error ?? 'Invalid shift.' }, { status: 400 })

  await db.workShift.update(id, data)
  await audit(req, {
    userId: user.id, action: 'WORK_SHIFT_UPDATE', entity: 'WorkShift', entityId: id,
    details: `Updated work shift "${data.name}" ${data.startTime}–${data.endTime} (${data.days})`,
  })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const user = await requireSupervisor()
  if (!user) {
    return NextResponse.json({ error: 'Only supervisors and admins can manage work shifts.' }, { status: 403 })
  }
  const url = new URL(req.url)
  const id = url.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Shift ID is required.' }, { status: 400 })
  const existing = await db.workShift.findById(id)
  if (!existing) return NextResponse.json({ error: 'Shift not found.' }, { status: 404 })

  // Unassign guards before deleting so no guard keeps a dangling shiftId
  const guards = await db.guard.findMany({ workShiftId: id })
  for (const g of guards) {
    await db.guard.update(g.id, { workShiftId: null })
  }
  await db.workShift.delete(id)
  await audit(req, {
    userId: user.id, action: 'WORK_SHIFT_DELETE', entity: 'WorkShift', entityId: id,
    details: `Deleted work shift "${existing.name}" and unassigned ${guards.length} guard(s)`,
  })
  return NextResponse.json({ ok: true })
}