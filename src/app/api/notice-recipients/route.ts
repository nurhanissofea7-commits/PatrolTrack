import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// ─── GET /api/notice-recipients — list all recipients ────────────────────────
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — supervisor access only' }, { status: 403 })
  }

  const allRecipients = await db.noticeRecipient.findAll()
  const recipients = allRecipients.sort((a: any, b: any) => {
    if (a.role !== b.role) return a.role.localeCompare(b.role)
    return a.name.localeCompare(b.name)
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

  if (!name) return NextResponse.json({ error: 'Name is required' }, { status: 400 })
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'A valid email address is required' }, { status: 400 })
  }
  if (role !== 'FACULTY_HEAD' && role !== 'DEPARTMENT_HEAD') {
    return NextResponse.json({ error: 'Role must be FACULTY_HEAD or DEPARTMENT_HEAD' }, { status: 400 })
  }

  const existing = await db.noticeRecipient.findOne('email', email)
  if (existing) {
    return NextResponse.json({ error: `A recipient with email "${email}" already exists` }, { status: 400 })
  }

  const recipient = await db.noticeRecipient.create({
    name,
    email,
    role,
    department,
  })

  return NextResponse.json({ recipient })
}