import { NextResponse } from 'next/server'
import { db } from '@/lib/firebase'

// Supervisor dashboard overview stats
export async function GET() {
  const guards = await db.guard.findAll()

  // Duty counts come from ATTENDANCE data (clock-in/out), never from login
  // state — being logged in does not mean being on duty.
  const openAttendanceByGuard = new Set<string>()
  const onBreakGuards = new Set<string>()
  const openRecords = await db.attendanceRecord.findMany({ status: 'OPEN' })
  for (const r of openRecords) openAttendanceByGuard.add(r.guardId)
  const openBreaks = await db.attendanceBreak.findAll()
  for (const b of openBreaks) {
    if (!b.breakEndAt && openAttendanceByGuard.has(b.guardId)) onBreakGuards.add(b.guardId)
  }
  const onDuty = [...openAttendanceByGuard].filter((id) => !onBreakGuards.has(id)).length
  const onBreak = onBreakGuards.size

  // Count guards on patrol based on ACTIVE patrol sessions (not guard status field)
  // This ensures the count matches the Active Patrols list shown on the dashboard
  const activeSessions = await db.patrolSession.findMany({ status: 'ACTIVE' })
  const onPatrol = new Set(activeSessions.map((s) => s.guardId)).size
  const activePatrols = activeSessions.length
  const completedSessions = await db.patrolSession.findMany({ status: { in: ['COMPLETED', 'COMPLETED_WITH_ISSUES'] } })
  const completedPatrols = completedSessions.length

  const verifications = await db.checkpointVerification.findAll()
  const missed = verifications.filter((v) => v.status === 'MISSED').length
  const late = verifications.filter((v) => v.timingStatus === 'LATE').length
  const flagged = verifications.filter((v) => v.status === 'FLAGGED' || v.suspicious).length

  const incidents = await db.incident.findAll()
  const openIncidents = incidents.filter((i) => i.status === 'OPEN' || i.status === 'INVESTIGATING').length
  const activeEmergencies = await db.emergencyAlert.count({ status: 'ACTIVE' })
  const scheduledToday = await db.patrolSchedule.count({ status: 'SCHEDULED' })

  const verified = verifications.filter((v) => v.status === 'VERIFIED').length
  const rejected = verifications.filter((v) => v.status === 'REJECTED').length
  const flaggedCount = verifications.filter((v) => v.status === 'FLAGGED').length

  return NextResponse.json({
    guardsOnDuty: onDuty,
    guardsOnBreak: onBreak,
    guardsOnPatrol: onPatrol,
    totalGuards: guards.length,
    activePatrols,
    completedPatrols,
    missedCheckpoints: missed,
    lateCheckpoints: late,
    flaggedSubmissions: flagged,
    openIncidents,
    activeEmergencies,
    scheduledToday,
    verification: {
      trueAcceptance: verified,
      trueRejection: rejected,
      falseAcceptance: 0,
      falseRejection: flaggedCount,
      total: verifications.length,
      successRate: verifications.length ? Math.round((verified / verifications.length) * 100) : 0,
    },
  })
}