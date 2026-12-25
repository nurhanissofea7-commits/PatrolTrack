import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import {
  klNow, computeDutyStatus, computePatrolStatus, displayAttendanceStatus,
} from '@/lib/attendance'

// GET /api/guards — enriched guard list.
// Each guard carries THREE independent status categories:
//   dutyStatus     (ON_DUTY | OFF_DUTY | ON_BREAK | ON_LEAVE | EMERGENCY)
//     → from attendance session / break / approved leave / SOS. Never from login.
//   patrolStatus   (ON_PATROL | COMPLETED | NOT_ON_PATROL)
//     → derived from ACTIVE patrolSessions only.
//   isOnline       (Online | Offline) — account presence, independent of both.
// Plus today's attendance indicator (clock-in time, PRESENT/LATE/NOT_CLOCKED_IN).
export async function GET() {
  const guards = await db.guard.findAll()
  const activeSessions = await db.patrolSession.findMany({ status: 'ACTIVE' })
  const today = klNow().dateStr

  // Today's attendance records (one map per guard — guards may have re-clocked)
  const todayRecords = await db.attendanceRecord.findAll()
  const attendanceByGuard = new Map<string, any>()
  for (const r of todayRecords) {
    if (r.attendanceDate !== today) continue
    const prev = attendanceByGuard.get(r.guardId)
    if (!prev || new Date(r.clockInAt).getTime() > new Date(prev.clockInAt).getTime()) {
      attendanceByGuard.set(r.guardId, r)
    }
  }

  const result: any[] = []
  for (const g of guards) {
    const user = await db.user.findById(g.userId)
    let supervisor = null
    if (g.supervisorId) {
      const sup = await db.supervisor.findById(g.supervisorId)
      if (sup) {
        const supUser = await db.user.findById(sup.userId)
        supervisor = { id: sup.id, name: supUser?.name || 'Unknown' }
      }
    }

    // ── Duty status (attendance-driven)
    const { dutyStatus, activeBreak } = await computeDutyStatus(g.id, g.status)

    // ── Assigned working shift
    let workShift: { id: string; name: string; startTime: string; endTime: string } | null = null
    if (g.workShiftId) {
      const ws = await db.workShift.findById(g.workShiftId)
      if (ws) workShift = { id: ws.id, name: ws.name, startTime: ws.startTime, endTime: ws.endTime }
    }

    // ── Patrol status (session-driven, independent of duty)
    const gSessions = activeSessions.filter((s) => s.guardId === g.id)
    const patrolStatus = computePatrolStatus(gSessions)

    // ── Today's attendance indicator
    const attendanceToday = attendanceByGuard.get(g.id) ?? null
    const attendanceIndicator = attendanceToday
      ? (displayAttendanceStatus(attendanceToday) === 'LATE' ? 'LATE' : 'PRESENT')
      : 'NOT_CLOCKED_IN'

    result.push({
      id: g.id,
      employeeId: g.employeeId,
      name: user?.name || 'Unknown',
      email: user?.email || '',
      phone: user?.phone || null,
      avatarColor: user?.avatarColor || 'emerald',
      rank: g.rank,
      shift: g.shift,
      status: dutyStatus, // duty status (kept for backwards-compatible clients)
      dutyStatus,
      patrolStatus,
      isOnline: g.isOnline,
      rating: g.rating || 5,
      supervisor,
      workShift,
      clockInAt: attendanceToday?.clockInAt ?? null,
      clockOutAt: attendanceToday?.clockOutAt ?? null,
      attendanceIndicator,
      lateMinutes: attendanceToday?.lateMinutes ?? 0,
      onBreakSince: activeBreak?.breakStartAt ?? null,
      currentLat: g.currentLat ?? null,
      currentLng: g.currentLng ?? null,
      currentAccuracy: g.currentAccuracy ?? null,
      lastLocationAt: g.lastLocationAt || null,
      batteryLevel: g.batteryLevel ?? null,
      deviceInfo: g.deviceInfo ?? null,
      licenseNumber: g.licenseNumber ?? null,
      hireDate: g.hireDate || new Date(),
      userStatus: user?.status || 'ACTIVE',
    })
  }
  result.sort((a, b) => a.name.localeCompare(b.name))
  return NextResponse.json({ guards: result })
}