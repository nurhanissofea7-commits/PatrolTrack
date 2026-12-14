import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'
import { sendNoticeEmail, saveDocument, validateDocument, deleteDocument } from '@/lib/email'

// ─── GET /api/notices — list all sent notices ────────────────────────────────
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — supervisor access only' }, { status: 403 })
  }

  const allNotices = await db.notice.findAll()
  const notices = allNotices
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 50)

  return NextResponse.json({ notices })
}

// ─── POST /api/notices — send a new notice via email ─────────────────────────
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden — supervisor access only' }, { status: 403 })
  }

  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return NextResponse.json({
      error: 'Email sending is not configured. Set SMTP_USER and SMTP_PASS in the .env file. For Gmail, use an App Password — see https://myaccount.google.com/apppasswords',
    }, { status: 500 })
  }

  const formData = await req.formData()
  const title = String(formData.get('title') || '').trim()
  const description = String(formData.get('description') || '').trim()
  const file = formData.get('document') as File | null
  const recipientIds = formData.getAll('recipientIds[]').filter(Boolean) as string[]

  if (!title) return NextResponse.json({ error: 'Title is required' }, { status: 400 })
  if (!description) return NextResponse.json({ error: 'Description is required' }, { status: 400 })
  if (!file || file.size === 0) {
    return NextResponse.json({ error: 'A document attachment is required (PDF, DOC, or DOCX)' }, { status: 400 })
  }

  const fileCheck = validateDocument(file.name, file.size)
  if (!fileCheck.valid) return NextResponse.json({ error: fileCheck.error }, { status: 400 })

  // Resolve recipients
  let recipients: { id: string; name: string; email: string }[] = []
  const allRecipients = await db.noticeRecipient.findAll()
  if (recipientIds.length > 0) {
    recipients = allRecipients
      .filter((r: any) => recipientIds.includes(r.id))
      .map((r: any) => ({ id: r.id, name: r.name, email: r.email }))
  } else {
    recipients = allRecipients.map((r: any) => ({ id: r.id, name: r.name, email: r.email }))
  }

  if (recipients.length === 0) {
    return NextResponse.json({
      error: 'No recipients found. Add faculty/department heads in the Recipients section first.',
    }, { status: 400 })
  }

  // Save the uploaded document
  let saved: { url: string; path: string; name: string }
  try {
    saved = await saveDocument(file)
  } catch (err: any) {
    return NextResponse.json({ error: `Failed to save document: ${err.message}` }, { status: 500 })
  }

  // Send emails
  const emails = recipients.map((r) => r.email)
  const result = await sendNoticeEmail({
    to: emails,
    subject: `[PatrolTrack Notice] ${title}`,
    title,
    description,
    sentByName: user.name,
    documentPath: saved.path,
    documentName: saved.name,
  })

  let status: string
  if (result.accepted.length === emails.length) status = 'SENT'
  else if (result.accepted.length > 0) status = 'PARTIAL'
  else status = 'FAILED'

  const errorMessage = result.errors.length > 0
    ? result.errors.slice(0, 5).join('; ')
    : null

  if (status === 'FAILED') {
    await deleteDocument(saved.path)
    return NextResponse.json({
      error: `Failed to send emails to any recipient. ${errorMessage ?? ''}`,
    }, { status: 500 })
  }

  const notice = await db.notice.create({
    title,
    description,
    documentUrl: saved.url,
    documentName: saved.name,
    sentById: user.id,
    sentByName: user.name,
    recipientCount: result.accepted.length,
    status,
    errorMessage,
  })

  return NextResponse.json({
    notice,
    sentTo: result.accepted,
    failed: result.rejected,
    errors: result.errors,
  })
}