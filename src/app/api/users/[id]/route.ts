import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'crypto'
import { db, generateId } from '@/lib/firebase'
import { getCurrentUser } from '@/lib/auth'

function hashPassword(pw: string) {
  return createHash('sha256').update('patroltrack$' + pw).digest('hex')
}

// PATCH /api/users/[id] — update a user (admin only)
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const currentUser = await getCurrentUser()
  if (!currentUser || currentUser.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 })
  }
  const { id } = await params
  const body = await req.json()

  const target = await db.user.findById(id)
  if (!target) return NextResponse.json({ error: 'User not found.' }, { status: 404 })

  // Prevent the last admin from disabling/demoting themselves
  if (target.role === 'ADMIN' && (body.status === 'DISABLED' || body.role === 'GUARD' || body.role === 'SUPERVISOR')) {
    const allUsers = await db.user.findAll()
    const adminCount = allUsers.filter((u) => u.role === 'ADMIN' && u.status === 'ACTIVE').length
    if (adminCount <= 1) {
      return NextResponse.json({ error: 'Cannot demote or disable the last administrator.' }, { status: 400 })
    }
  }

  const newRole = body.role ? body.role.toUpperCase() : target.role

  // Update user fields
  const updateData: Record<string, any> = {}
  if (body.name !== undefined) updateData.name = body.name
  if (body.email !== undefined) updateData.email = body.email.toLowerCase()
  if (body.phone !== undefined) updateData.phone = body.phone
  if (body.avatarColor !== undefined) updateData.avatarColor = body.avatarColor
  if (body.status !== undefined) {
    updateData.status = body.status
    updateData.failedLogins = body.status === 'ACTIVE' ? 0 : target.failedLogins
  }
  if (body.role !== undefined) updateData.role = newRole
  await db.user.update(id, updateData)

  // Role change: create/remove guard/supervisor records
  if (body.role && body.role.toUpperCase() !== target.role) {
    const existingGuard = await db.guard.findOne('userId', id)
    if (existingGuard) await db.guard.delete(existingGuard.id)
    const existingSup = await db.supervisor.findOne('userId', id)
    if (existingSup) await db.supervisor.delete(existingSup.id)

    if (body.role.toUpperCase() === 'GUARD') {
      const guardCount = (await db.guard.findAll()).length
      await db.guard.create({
        userId: id,
        employeeId: `SEC-${new Date().getFullYear()}-${String(guardCount + 1).padStart(4, '0')}`,
        rank: body.rank || 'Officer',
        shift: body.shift || 'DAY',
        supervisorId: body.supervisorId || null,
        status: 'OFF_DUTY',
        isOnline: false,
        rating: 5.0,
        hireDate: new Date(),
      })
    } else if (body.role.toUpperCase() === 'SUPERVISOR') {
      await db.supervisor.create({
        userId: id,
        department: body.department || 'Operations',
      })
    }
  } else {
    // Update existing role-specific fields
    const guard = await db.guard.findOne('userId', id)
    if (guard && (body.rank || body.shift || body.supervisorId !== undefined || body.licenseNumber !== undefined)) {
      const guardUpdate: Record<string, any> = {}
      if (body.rank !== undefined) guardUpdate.rank = body.rank
      if (body.shift !== undefined) guardUpdate.shift = body.shift
      if (body.supervisorId !== undefined) guardUpdate.supervisorId = body.supervisorId || null
      if (body.licenseNumber !== undefined) guardUpdate.licenseNumber = body.licenseNumber
      await db.guard.update(guard.id, guardUpdate)
    }
    const sup = await db.supervisor.findOne('userId', id)
    if (sup && body.department) {
      await db.supervisor.update(sup.id, { department: body.department })
    }
  }

  await db.auditLog.create({
    userId: currentUser.id,
    action: 'USER_MODIFY',
    entity: 'User',
    entityId: id,
    details: `Updated user ${target.name} — ${Object.keys(body).join(', ')}`,
    ip: req.headers.get('x-forwarded-for') || undefined,
  })

  return NextResponse.json({ ok: true })
}

// DELETE /api/users/[id] — permanently delete a user AND all related records (admin only)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const currentUser = await getCurrentUser()
  if (!currentUser || currentUser.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 })
  }
  const { id } = await params

  const target = await db.user.findById(id)
  if (!target) {
    return NextResponse.json({ error: 'User not found.' }, { status: 404 })
  }

  // Prevent self-deletion
  if (id === currentUser.id) {
    return NextResponse.json({ error: 'You cannot delete your own account.' }, { status: 400 })
  }

  // Prevent deleting the last admin
  if (target.role === 'ADMIN') {
    const allUsers = await db.user.findAll()
    const adminCount = allUsers.filter((u) => u.role === 'ADMIN' && u.status === 'ACTIVE').length
    if (adminCount <= 1) {
      return NextResponse.json({ error: 'Cannot delete the last administrator.' }, { status: 400 })
    }
  }

  let deletedCount = 0

  try {
    // ─── 1. Find and delete the Guard record (if this user is a guard) ───
    const guard = await db.guard.findOne('userId', id)
    if (guard) {
      // 1a. Delete all PatrolSessions for this guard (+ their verifications + session-linked incidents)
      const sessions = await db.patrolSession.findMany({ guardId: guard.id })
      for (const session of sessions) {
        // Delete verifications linked to this session
        const sessionVerifs = await db.checkpointVerification.findMany({ sessionId: session.id })
        for (const v of sessionVerifs) {
          await db.checkpointVerification.delete(v.id)
          deletedCount++
        }
        // Delete incidents linked to this session
        const sessionIncidents = await db.incident.findMany({ sessionId: session.id })
        for (const inc of sessionIncidents) {
          await db.incident.delete(inc.id)
          deletedCount++
        }
        // Delete the session itself
        await db.patrolSession.delete(session.id)
        deletedCount++
      }

      // 1b. Delete all PatrolSchedules assigned to this guard
      const schedules = await db.patrolSchedule.findMany({ guardId: guard.id })
      for (const schedule of schedules) {
        await db.patrolSchedule.delete(schedule.id)
        deletedCount++
      }

      // 1c. Delete all CheckpointVerifications by this guard (standalone, not linked to sessions already deleted)
      const verifs = await db.checkpointVerification.findMany({ guardId: guard.id })
      for (const v of verifs) {
        await db.checkpointVerification.delete(v.id)
        deletedCount++
      }

      // 1d. Delete all Incidents reported by/for this guard
      const guardIncidents = await db.incident.findMany({ guardId: guard.id })
      for (const inc of guardIncidents) {
        await db.incident.delete(inc.id)
        deletedCount++
      }

      // 1e. Delete all EmergencyAlerts (SOS) by this guard
      const alerts = await db.emergencyAlert.findMany({ guardId: guard.id })
      for (const alert of alerts) {
        await db.emergencyAlert.delete(alert.id)
        deletedCount++
      }

      // 1f. Delete the guard record itself
      await db.guard.delete(guard.id)
      deletedCount++
    }

    // ─── 2. Find and delete the Supervisor record (if this user is a supervisor) ───
    const supervisor = await db.supervisor.findOne('userId', id)
    if (supervisor) {
      // Null out guard.supervisorId references (don't delete the guards, just unlink)
      const allGuards = await db.guard.findAll()
      for (const g of allGuards) {
        if (g.supervisorId === supervisor.id) {
          await db.guard.update(g.id, { supervisorId: null })
        }
      }
      await db.supervisor.delete(supervisor.id)
      deletedCount++
    }

    // ─── 3. Delete EmergencyAlerts where guardUserId = user.id (covers non-guard SOS) ───
    const userAlerts = await db.emergencyAlert.findMany({ guardUserId: id })
    for (const alert of userAlerts) {
      await db.emergencyAlert.delete(alert.id)
      deletedCount++
    }

    // ─── 4. Delete Incidents where reportedById = user.id ───
    const reportedIncidents = await db.incident.findMany({ reportedById: id })
    for (const inc of reportedIncidents) {
      await db.incident.delete(inc.id)
      deletedCount++
    }

    // ─── 5. Delete Notifications addressed to this user ───
    const notifications = await db.notification.findMany({ userId: id })
    for (const n of notifications) {
      await db.notification.delete(n.id)
      deletedCount++
    }

    // ─── 6. Delete Announcements authored by this user ───
    const announcements = await db.announcement.findMany({ authorId: id })
    for (const a of announcements) {
      await db.announcement.delete(a.id)
      deletedCount++
    }

    // ─── 7. Delete AuditLog entries for this user ───
    const auditLogs = await db.auditLog.findMany({ userId: id })
    for (const log of auditLogs) {
      await db.auditLog.delete(log.id)
      deletedCount++
    }

    // ─── 8. Finally, delete the User record itself ───
    await db.user.delete(id)
    deletedCount++

    // Log the deletion action (use the current admin's ID since target is gone)
    await db.auditLog.create({
      userId: currentUser.id,
      action: 'USER_DELETE',
      entity: 'User',
      entityId: id,
      details: `Permanently deleted user "${target.name}" (${target.email}) and ${deletedCount - 1} related records`,
      ip: req.headers.get('x-forwarded-for') || undefined,
      deviceInfo: req.headers.get('user-agent') || undefined,
    } as any)

    return NextResponse.json({ ok: true, deletedCount })
  } catch (error: any) {
    console.error('[DELETE /api/users]', error)
    return NextResponse.json(
      { error: `Failed to delete user: ${error?.message || 'Unknown error'}` },
      { status: 500 }
    )
  }
}
