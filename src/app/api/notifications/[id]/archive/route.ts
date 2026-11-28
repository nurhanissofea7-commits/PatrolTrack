import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// Archive a notification — sets archived: true + archivedAt (does NOT delete)
export async function PATCH(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  await db.notification.update(id, {
    archived: true,
    archivedAt: new Date().toISOString(),
  })
  return NextResponse.json({ ok: true })
}