import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'

// ─── GET /api/notice-recipients — list all recipients ────────────────────────
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — supervisor access only' }, { status: 403 })
  }

  const recipients = await db.noticeRecipient.findMany({
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
  })

  return NextResponse.json({ recipients })
}

// ─── POST /api/notice-recipients — add a new recipient ───────────────────────
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — supervisor access only' }, { status: 403 })
  }

  const body = await req.json()
  const name = String(body.name || '').trim()
  const email = String(body.email || '').trim().toLowerCase()
  const role = String(body.role || '').toUpperCase()
  const department = body.department ? String(body.department).trim() : null

  // ─── Validation ────────────────────────────────────────────────────────────
  if (!name) {
    return NextResponse.json({ error: 'Name is required' }, { status: 400 })
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'A valid email address is required' }, { status: 400 })
  }
  if (role !== 'FACULTY_HEAD' && role !== 'DEPARTMENT_HEAD') {
    return NextResponse.json({ error: 'Role must be FACULTY_HEAD or DEPARTMENT_HEAD' }, { status: 400 })
  }

  // ─── Check for duplicate email ──────────────────────────────────────────────
  const existing = await db.noticeRecipient.findUnique({ where: { email } })
  if (existing) {
    return NextResponse.json({ error: `A recipient with email "${email}" already exists` }, { status: 400 })
  }

  const recipient = await db.noticeRecipient.create({
    data: { name, email, role, department },
  })

  return NextResponse.json({ recipient })
}