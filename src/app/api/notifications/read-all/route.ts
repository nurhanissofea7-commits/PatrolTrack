import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// Mark all unread notifications as read for the current user — single operation
export async function POST(request: NextRequest) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json().catch(() => ({}))
  const ids: string[] = body.ids ?? []

  // If specific IDs provided, mark only those as read
  // Otherwise mark ALL unread notifications (visible to this user) as read
  const OPERATIONAL_TYPES = [
    'PATROL_STARTING', 'PATROL_COMPLETE', 'MISSED_CHECKPOINT', 'LATE_CHECKPOINT',
    'INVALID_VERIFICATION', 'INCIDENT', 'SOS', 'GUARD_OFFLINE', 'SUSPICIOUS',
  ]
  const SYSTEM_TYPES = ['USER_LOGIN', 'LOGIN_FAILED', 'USER_MODIFY', 'USER_CREATE', 'SCHEDULE_CREATE', 'SETTINGS_UPDATE']

  const all = await db.notification.findAll()
  const toMark = ids.length > 0
    ? all.filter((n) => ids.includes(n.id) && !n.read)
    : all.filter((n) => {
        if (n.read) return false
        if (n.archived) return false
        if (n.userId === user.id) return true
        if (n.type === 'ANNOUNCEMENT' || n.audience === 'ALL') return true
        if (user.role === 'ADMIN') return SYSTEM_TYPES.includes(n.type)
        if (user.role === 'SUPERVISOR') return OPERATIONAL_TYPES.includes(n.type)
        return OPERATIONAL_TYPES.includes(n.type)
      })

  // Update each unread notification
  await Promise.all(
    toMark.map((n) => db.notification.update(n.id, { read: true }))
  )

  return NextResponse.json({ ok: true, marked: toMark.length })
}