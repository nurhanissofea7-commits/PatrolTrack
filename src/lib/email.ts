import nodemailer from 'nodemailer'
import path from 'path'
import fs from 'fs/promises'

// ─── Gmail SMTP transporter ──────────────────────────────────────────────────
// Configure via .env:
//   SMTP_HOST=smtp.gmail.com
//   SMTP_PORT=587
//   SMTP_USER=your-email@gmail.com
//   SMTP_PASS=your-app-password
//   SMTP_FROM_NAME=PatrolTrack Notices
//   SMTP_FROM_EMAIL=your-email@gmail.com

let transporter: nodemailer.Transporter | null = null

function getTransporter(): nodemailer.Transporter {
  if (transporter) return transporter

  const host = process.env.SMTP_HOST || 'smtp.gmail.com'
  const port = parseInt(process.env.SMTP_PORT || '587')
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASS

  if (!user || !pass) {
    throw new Error(
      'SMTP credentials not configured. Set SMTP_USER and SMTP_PASS in your .env file. ' +
      'For Gmail, use an App Password (not your regular password) — see https://myaccount.google.com/apppasswords'
    )
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465, // true for 465, false for 587
    auth: { user, pass },
  })

  return transporter
}

export interface SendNoticeEmailParams {
  to: string[]
  subject: string
  title: string
  description: string
  sentByName: string
  documentPath?: string  // absolute path to the file on disk
  documentName?: string
}

export interface SendNoticeEmailResult {
  accepted: string[]
  rejected: string[]
  errors: string[]
}

/**
 * Send a notice email to one or more recipients, with an optional file attachment.
 * Returns the accepted/rejected lists so the caller can record partial failures.
 */
export async function sendNoticeEmail(params: SendNoticeEmailParams): Promise<SendNoticeEmailResult> {
  const { to, subject, title, description, sentByName, documentPath, documentName } = params

  const transport = getTransporter()
  const fromName = process.env.SMTP_FROM_NAME || 'PatrolTrack Notices'
  const fromEmail = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || ''

  // Build HTML email body
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 640px; margin: 0 auto; padding: 24px;">
      <div style="background: linear-gradient(135deg, #7c3aed 0%, #a855f7 100%); padding: 24px; border-radius: 12px 12px 0 0; color: white;">
        <h1 style="margin: 0; font-size: 20px; font-weight: 700;">PatrolTrack — Official Notice</h1>
        <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Security Operations Department</p>
      </div>
      <div style="background: #ffffff; padding: 24px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
        <h2 style="margin: 0 0 16px; font-size: 18px; color: #111827;">${escapeHtml(title)}</h2>
        <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #374151; white-space: pre-wrap;">${escapeHtml(description)}</p>
        ${documentName ? `
          <div style="margin: 16px 0; padding: 12px 16px; background: #f3f4f6; border-radius: 8px; border: 1px solid #e5e7eb;">
            <p style="margin: 0; font-size: 13px; color: #6b7280;">Attached document:</p>
            <p style="margin: 4px 0 0; font-size: 14px; font-weight: 600; color: #7c3aed;">📎 ${escapeHtml(documentName)}</p>
          </div>
        ` : ''}
        <hr style="margin: 20px 0; border: none; border-top: 1px solid #e5e7eb;">
        <p style="margin: 0; font-size: 12px; color: #9ca3af;">
          This notice was sent by <strong>${escapeHtml(sentByName)}</strong> via PatrolTrack Security Patrol Management System.<br>
          Sent at ${new Date().toLocaleString()}
        </p>
      </div>
    </div>
  `

  // Build text fallback
  const text = `PatrolTrack — Official Notice\n\nTitle: ${title}\n\n${description}\n\n${documentName ? `Attached document: ${documentName}\n` : ''}Sent by: ${sentByName}\nSent at: ${new Date().toLocaleString()}`

  // Build attachments
  const attachments: nodemailer.SendMailOptions['attachments'] = []
  if (documentPath && documentName) {
    try {
      await fs.access(documentPath)
      attachments.push({
        filename: documentName,
        path: documentPath,
      })
    } catch {
      console.warn(`[email] Attachment file not found: ${documentPath}`)
    }
  }

  const accepted: string[] = []
  const rejected: string[] = []
  const errors: string[] = []

  // Send individually so we can track which recipients succeeded/failed
  for (const recipient of to) {
    try {
      const info = await transport.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to: recipient,
        subject,
        text,
        html,
        attachments,
      })
      if (info.accepted && info.accepted.length > 0) {
        accepted.push(recipient)
      } else {
        rejected.push(recipient)
      }
    } catch (err: any) {
      rejected.push(recipient)
      errors.push(`${recipient}: ${err.message}`)
    }
  }

  return { accepted, rejected, errors }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// ─── File upload helpers ─────────────────────────────────────────────────────
// Uses /tmp directory (writable on Vercel serverless) instead of public/ (read-only on Vercel).
// For small files (<900KB), also returns a base64 data URL so the document can be
// viewed later from the notice history. Large files are emailed but not persisted
// for online viewing (Firestore has a 1MB document limit).

const ALLOWED_EXTENSIONS = ['.pdf', '.doc', '.docx']
const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10 MB
const MAX_BASE64_SIZE = 900 * 1024 // 900KB — base64 of this is ~1.2MB, within Firestore's 1MB doc limit
const UPLOAD_DIR = path.join('/tmp', 'uploads', 'notices')

export function validateDocument(filename: string, size: number): { valid: boolean; error?: string } {
  const ext = path.extname(filename).toLowerCase()
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return { valid: false, error: `File type "${ext}" is not allowed. Only PDF, DOC, and DOCX files are accepted.` }
  }
  if (size > MAX_FILE_SIZE) {
    return { valid: false, error: `File size (${(size / 1024 / 1024).toFixed(1)} MB) exceeds the 10 MB limit.` }
  }
  return { valid: true }
}

export async function saveDocument(file: File): Promise<{ url: string; path: string; name: string }> {
  const ext = path.extname(file.name).toLowerCase()
  const timestamp = Date.now()
  const random = Math.random().toString(36).substring(2, 8)
  const filename = `notice_${timestamp}_${random}${ext}`
  const filePath = path.join(UPLOAD_DIR, filename)

  // Ensure /tmp upload directory exists (writable on Vercel)
  await fs.mkdir(UPLOAD_DIR, { recursive: true })

  // Write the file to /tmp for email attachment
  const buffer = Buffer.from(await file.arrayBuffer())
  await fs.writeFile(filePath, buffer)

  // For small files, create a base64 data URL so the document can be viewed later
  // from the notice history. Large files are emailed but not persisted for viewing.
  let url: string
  if (buffer.length <= MAX_BASE64_SIZE) {
    const base64 = buffer.toString('base64')
    const mimeType = ext === '.pdf' ? 'application/pdf' : 'application/octet-stream'
    url = `data:${mimeType};base64,${base64}`
  } else {
    // File too large for Firestore — just reference the filename
    url = `/uploads/notices/${filename}`
  }

  return {
    url,
    path: filePath,
    name: file.name,
  }
}

export async function deleteDocument(filePath: string): Promise<void> {
  try {
    await fs.unlink(filePath)
  } catch {
    // Ignore errors (file may not exist or already cleaned up)
  }
}