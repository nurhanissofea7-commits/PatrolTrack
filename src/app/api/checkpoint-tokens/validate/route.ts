import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

// POST /api/checkpoint-tokens/validate — validate a scanned barcode token
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await req.json()
  const { token: tokenString, checkpointId, patrolSessionId, scannerType, verificationMode } = body

  if (!tokenString || !checkpointId) {
    return NextResponse.json({
      valid: false,
      errorCode: 'INVALID_TOKEN',
      message: 'Token and checkpointId are required.',
    })
  }

  // 1. Token exists
  const tokenRecord = await db.checkpointToken.findOne('token', tokenString)
  if (!tokenRecord) {
    return NextResponse.json({
      valid: false,
      errorCode: 'INVALID_TOKEN',
      message: 'This barcode is invalid. Please scan the assigned checkpoint barcode.',
    })
  }

  // 2. Token revoked
  if (tokenRecord.status === 'REVOKED' || tokenRecord.revokedAt) {
    return NextResponse.json({
      valid: false,
      errorCode: 'TOKEN_REVOKED',
      message: 'This barcode has been revoked. Please request a new barcode.',
    })
  }

  // 3. Token already used
  if (tokenRecord.status === 'USED' || tokenRecord.usedAt) {
    return NextResponse.json({
      valid: false,
      errorCode: 'TOKEN_ALREADY_USED',
      message: 'This barcode has already been used.',
    })
  }

  // 4. Token expired
  const now = new Date()
  const expiresAt = new Date(tokenRecord.expiresAt)
  if (now > expiresAt) {
    await db.checkpointToken.update(tokenRecord.id, { status: 'EXPIRED' })
    return NextResponse.json({
      valid: false,
      errorCode: 'TOKEN_EXPIRED',
      message: 'This checkpoint barcode has expired. Please request a new barcode.',
    })
  }

  // 5. Token belongs to the correct checkpoint
  if (tokenRecord.checkpointId !== checkpointId) {
    return NextResponse.json({
      valid: false,
      errorCode: 'WRONG_CHECKPOINT',
      message: 'This barcode does not belong to the selected checkpoint.',
    })
  }

  // 6-9. Patrol and guard validation
  if (patrolSessionId) {
    const session = await db.patrolSession.findById(patrolSessionId)
    if (!session || session.status !== 'ACTIVE') {
      return NextResponse.json({
        valid: false,
        errorCode: 'PATROL_NOT_ACTIVE',
        message: 'You do not have an active patrol session.',
      })
    }

    const checkpoint = await db.checkpoint.findById(checkpointId)
    if (!checkpoint || checkpoint.routeId !== session.routeId) {
      return NextResponse.json({
        valid: false,
        errorCode: 'CHECKPOINT_NOT_ASSIGNED',
        message: 'This checkpoint is not assigned to your current patrol.',
      })
    }

    if (session.guardId && user.guardId && session.guardId !== user.guardId) {
      return NextResponse.json({
        valid: false,
        errorCode: 'UNAUTHORIZED_GUARD',
        message: 'You are not authorized for this patrol.',
      })
    }
  }

  // Validation succeeded — mark token as SCANNED
  const scanTimestamp = now.toISOString()
  await db.checkpointToken.update(tokenRecord.id, {
    status: 'SCANNED',
    scannedAt: scanTimestamp,
    guardId: user.guardId ?? user.id,
    verificationMode: verificationMode || 'REAL',
  })

  // Audit log
  await db.auditLog.create({
    userId: user.id,
    action: 'BARCODE_VALIDATED',
    entity: 'CheckpointToken',
    entityId: tokenRecord.id,
    details: `Token ${tokenString} validated successfully. Mode: ${verificationMode || 'REAL'}. Scanner: ${scannerType || 'camera'}.`,
    ip: req.headers.get('x-forwarded-for') || undefined,
  })

  return NextResponse.json({
    valid: true,
    message: 'Barcode Verified Successfully',
    tokenId: tokenRecord.id,
    checkpointId,
    scanTimestamp,
    verificationMode: verificationMode || 'REAL',
  })
}