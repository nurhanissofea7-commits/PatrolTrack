import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'

// ─── DELETE /api/notice-recipients/[id] — remove a recipient ─────────────────
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — supervisor access only' }, { status: 403 })
  }

  const { id } = await params

  const existing = await db.noticeRecipient.findUnique({ where: { id } })
  if (!existing) {
    return NextResponse.json({ error: 'Recipient not found' }, { status: 404 })
  }

  await db.noticeRecipient.delete({ where: { id } })

  return NextResponse.json({ success: true })
}