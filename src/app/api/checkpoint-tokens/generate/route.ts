import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// Generate a random token: PTCHK-XXXXXXXXXXXX (12 hex chars)
function generateTokenString(): string {
  const chars = '0123456789ABCDEF'
  let token = 'PTCHK-'
  for (let i = 0; i < 12; i++) {
    token += chars[Math.floor(Math.random() * chars.length)]
  }
  return token
}

// POST /api/checkpoint-tokens/generate — generate a barcode token
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await req.json()
  const { checkpointId, patrolSessionId, validityDuration } = body

  if (!checkpointId) {
    return NextResponse.json({ error: 'checkpointId is required.' }, { status: 400 })
  }

  const checkpoint = await db.checkpoint.findById(checkpointId)
  if (!checkpoint) {
    return NextResponse.json({ error: 'Checkpoint not found.' }, { status: 404 })
  }

  // Generate unique token (check for collisions)
  let tokenString = generateTokenString()
  let existing = await db.checkpointToken.findOne('token', tokenString)
  let attempts = 0
  while (existing && attempts < 5) {
    tokenString = generateTokenString()
    existing = await db.checkpointToken.findOne('token', tokenString)
    attempts++
  }

  const now = new Date()
  const duration = validityDuration || 60 // default 60 minutes
  const expiresAt = new Date(now.getTime() + duration * 60 * 1000)

  const token = await db.checkpointToken.create({
    token: tokenString,
    checkpointId,
    patrolSessionId: patrolSessionId ?? null,
    guardId: null,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    scannedAt: null,
    usedAt: null,
    revokedAt: null,
    status: 'ACTIVE',
    verificationMode: 'REAL',
  })

  // Audit log
  await db.auditLog.create({
    userId: user.id,
    action: 'TOKEN_GENERATED',
    entity: 'CheckpointToken',
    entityId: token.id,
    details: `Token ${tokenString} generated for checkpoint ${checkpoint.code} (${checkpoint.name}). Valid for ${duration} minutes.`,
    ip: req.headers.get('x-forwarded-for') || undefined,
  })

  return NextResponse.json({ token })
}