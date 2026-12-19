import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// Category mapping — maps existing notification types to visual categories
// without changing stored data
const CATEGORY_MAP: Record<string, string[]> = {
  emergency: ['SOS'],
  warning: ['MISSED_CHECKPOINT', 'LATE_CHECKPOINT', 'INVALID_VERIFICATION', 'SUSPICIOUS', 'GUARD_OFFLINE', 'INCIDENT'],
  information: ['PATROL_STARTING', 'ANNOUNCEMENT', 'USER_LOGIN', 'LOGIN_FAILED', 'USER_MODIFY', 'USER_CREATE', 'SCHEDULE_CREATE', 'SETTINGS_UPDATE'],
  success: ['PATROL_COMPLETE'],
}

function getCategoryForType(type: string): string {
  for (const [category, types] of Object.entries(CATEGORY_MAP)) {
    if (types.includes(type)) return category
  }
  return 'information'
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const filterCategory = searchParams.get('category')   // emergency | warning | information | success
  const filterPriority = searchParams.get('priority')   // CRITICAL | HIGH | NORMAL | LOW
  const filterUnread = searchParams.get('unread') === 'true'
  const filterArchived = searchParams.get('archived')   // 'true' to show archived, default excludes
  const searchQuery = searchParams.get('q')?.toLowerCase().trim()
  const limit = Math.min(parseInt(searchParams.get('limit') || '100'), 200)

  const notifications = await db.notification.findAll()

  // Define which notification types are "operational" (for supervisors) vs "system-level" (for admins)
  const OPERATIONAL_TYPES = [
    'PATROL_STARTING', 'PATROL_COMPLETE', 'MISSED_CHECKPOINT', 'LATE_CHECKPOINT',
    'INVALID_VERIFICATION', 'INCIDENT', 'SOS', 'GUARD_OFFLINE', 'SUSPICIOUS',
  ]
  const SYSTEM_TYPES = ['USER_LOGIN', 'LOGIN_FAILED', 'USER_MODIFY', 'USER_CREATE', 'SCHEDULE_CREATE', 'SETTINGS_UPDATE']

  // Step 1: Role-based filtering
  let filtered = notifications.filter((n) => {
    // Personal notifications always show
    if (n.userId === user.id) return true

    // Admins: ONLY see announcements (audience ALL or ADMIN) + system-level notifications
    if (user.role === 'ADMIN') {
      if (n.type === 'ANNOUNCEMENT' && (n.audience === 'ALL' || n.audience === 'ADMIN')) return true
      return SYSTEM_TYPES.includes(n.type)
    }

    // Supervisors: see announcements (ALL or SUPERVISOR) + operational notifications
    if (user.role === 'SUPERVISOR') {
      if (n.type === 'ANNOUNCEMENT' && (n.audience === 'ALL' || n.audience === 'SUPERVISOR')) return true
      if (n.audience === 'ALL') return true
      return OPERATIONAL_TYPES.includes(n.type)
    }

    // Guards: see announcements (ALL or GUARD) + their own operational notifications
    if (n.type === 'ANNOUNCEMENT' && (n.audience === 'ALL' || n.audience === 'GUARD')) return true
    if (n.audience === 'ALL') return true
    return OPERATIONAL_TYPES.includes(n.type)
  })

  // Step 2: Archived filtering (exclude archived by default, show only archived if ?archived=true)
  if (filterArchived === 'true') {
    filtered = filtered.filter((n) => n.archived === true)
  } else {
    filtered = filtered.filter((n) => !n.archived)
  }

  // Step 3: Category filtering
  if (filterCategory && CATEGORY_MAP[filterCategory]) {
    filtered = filtered.filter((n) => CATEGORY_MAP[filterCategory].includes(n.type))
  }

  // Step 4: Priority filtering
  if (filterPriority) {
    filtered = filtered.filter((n) => n.priority === filterPriority)
  }

  // Step 5: Unread filtering
  if (filterUnread) {
    filtered = filtered.filter((n) => !n.read)
  }

  // Step 6: Search filtering
  if (searchQuery) {
    filtered = filtered.filter((n) =>
      n.title?.toLowerCase().includes(searchQuery) ||
      n.message?.toLowerCase().includes(searchQuery) ||
      n.type?.toLowerCase().includes(searchQuery)
    )
  }

  // Sort newest first
  filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  // Calculate counts (from the full role-filtered set, before category/priority/search filters)
  const allForUser = notifications.filter((n) => {
    if (n.archived) return false
    if (n.userId === user.id) return true
    if (user.role === 'ADMIN') {
      if (n.type === 'ANNOUNCEMENT' && (n.audience === 'ALL' || n.audience === 'ADMIN')) return true
      return SYSTEM_TYPES.includes(n.type)
    }
    if (user.role === 'SUPERVISOR') {
      if (n.type === 'ANNOUNCEMENT' && (n.audience === 'ALL' || n.audience === 'SUPERVISOR')) return true
      if (n.audience === 'ALL') return true
      return OPERATIONAL_TYPES.includes(n.type)
    }
    if (n.type === 'ANNOUNCEMENT' && (n.audience === 'ALL' || n.audience === 'GUARD')) return true
    if (n.audience === 'ALL') return true
    return OPERATIONAL_TYPES.includes(n.type)
  })

  const counts = {
    total: allForUser.length,
    unread: allForUser.filter((n) => !n.read).length,
    critical: allForUser.filter((n) => n.priority === 'CRITICAL' && !n.read).length,
    archived: notifications.filter((n) => n.archived === true).length,
  }

  return NextResponse.json({
    notifications: filtered.slice(0, limit).map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.message,
      priority: n.priority,
      read: n.read ?? false,
      audience: n.audience,
      relatedId: n.relatedId ?? null,
      createdAt: n.createdAt,
      archived: n.archived ?? false,
      archivedAt: n.archivedAt ?? null,
      category: getCategoryForType(n.type),
    })),
    counts,
  })
}