// Frontend API helpers
import type {
  Guard, PatrolRoute, Checkpoint, Schedule, PatrolSession,
  Incident, AppNotification, Announcement, AuditLog, DashboardStats, SessionUser,
  CheckpointToken, TokenValidationResult, ReferenceLocation,
} from './types'

import type { GuardAttendanceMe, WorkShift, AttendanceRecord, LeaveRecord } from './types'

const TOKEN_KEY = 'pt_session_token'

export function getToken(): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(TOKEN_KEY, token)
}

export function clearToken(): void {
  if (typeof window === 'undefined') return
  localStorage.removeItem(TOKEN_KEY)
}

function authHeaders(): Record<string, string> {
  const token = getToken()
  return token ? { 'x-session': token } : {}
}

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', headers: authHeaders() })
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`)
  return res.json()
}

async function post<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error((data as { error?: string })?.error || `POST ${url} failed: ${res.status}`)
  return data as T
}

async function patch<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error((data as { error?: string })?.error || `PATCH ${url} failed: ${res.status}`)
  return data as T
}

async function del<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    method: 'DELETE',
    headers: authHeaders(),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error((data as { error?: string })?.error || `DELETE ${url} failed: ${res.status}`)
  return data as T
}

export const api = {
  // auth
  login: async (email: string, password: string) => {
    const res = await post<{ user: SessionUser; token: string }>('/api/auth/login', { email, password })
    if (res.token) setToken(res.token)
    return res
  },
  logout: async () => {
    try { await post('/api/auth/logout') } catch {}
    clearToken()
  },
  me: () => get<{ user: SessionUser | null }>('/api/auth/me'),

  // dashboard
  dashboard: () => get<DashboardStats>('/api/dashboard'),

  // guards
  guards: () => get<{ guards: Guard[] }>('/api/guards'),
  guard: (id: string) => get<{ guard: Guard; sessions: PatrolSession[]; incidents: Incident[]; patrolStats: { total: number; completed: number; withIssues: number; active: number; avgRating: number } }>(`/api/guards/${id}`),

    // routes
  routes: () => get<{ routes: PatrolRoute[] }>('/api/routes'),
  createRoute: (body: Record<string, unknown>) => post('/api/routes', body),
  updateRoute: (id: string, body: Record<string, unknown>) => patch(`/api/routes/${id}`, body),
  deleteRoute: (id: string) => post(`/api/routes/${id}/delete`, {}),

  // checkpoints
  checkpoints: (routeId?: string) => get<{ checkpoints: Checkpoint[] }>(`/api/checkpoints${routeId ? `?routeId=${routeId}` : ''}`),
  createCheckpoint: (body: Record<string, unknown>) => post('/api/checkpoints', body),
  updateCheckpoint: (id: string, body: Record<string, unknown>) => patch(`/api/checkpoints/${id}`, body),
  deleteCheckpoint: (id: string) => del(`/api/checkpoints/${id}`),
  // Reference locations (UiTM Arau buildings etc.) — managed via Checkpoints page
  locations: () => get<{ locations: ReferenceLocation[] }>('/api/locations'),
  createLocation: (body: { name: string; lat: number | string; lng: number | string; description?: string | null }) => post<{ location: ReferenceLocation }>('/api/locations', body),
  updateLocation: (id: string, body: { name?: string; lat?: number | string; lng?: number | string; description?: string | null }) => patch('/api/locations/' + id, body),
  deleteLocation: (id: string) => del<{ ok: boolean; detachedCheckpoints: number }>('/api/locations/' + id),

  // schedules
  schedules: () => get<{ schedules: Schedule[] }>('/api/schedules'),
  createSchedule: (body: Partial<Schedule>) => post('/api/schedules', body),

  // patrols
  patrols: (guardId?: string, status?: string) =>
    get<{ sessions: PatrolSession[] }>(`/api/patrols${[guardId && `guardId=${guardId}`, status && `status=${status}`].filter(Boolean).length ? '?' + [guardId && `guardId=${guardId}`, status && `status=${status}`].filter(Boolean).join('&') : ''}`),
  patrol: (id: string) => get<{ session: PatrolSession & { checkpoints: (Checkpoint & { verification: Verification | null })[] } }>(`/api/patrols/${id}`),
  startPatrol: (body: { scheduleId?: string; routeId: string; guardId?: string; startLat?: number; startLng?: number }) =>
    post<{ session: PatrolSession & { checkpoints: Checkpoint[] } }>('/api/patrols/start', body),
  endPatrol: (id: string, body: { endLat?: number; endLng?: number; notes?: string }) =>
    post<{ session: PatrolSession; report: string; status: string }>(`/api/patrols/${id}/end`, body),

  // verifications
  submitVerification: (body: {
    sessionId: string
    checkpointId: string
    photo: string
    lat: number
    lng: number
    gpsAccuracy: number
    clientTimestamp: string
    checklist: { q: string; a: string; critical?: boolean }[]
    notes?: string
    deviceInfo?: string
  }) => post<{
    status: string
    reason: string | null
    timingStatus: string
    distance: number
    withinGeofence: boolean
    flags: string[]
    verification: { id: string }
    checkpoint: { code: string; name: string; sequence: number }
  }>('/api/verifications', body),

    // checkpoint tokens (barcode verification)
  generateToken: (checkpointId: string, patrolSessionId?: string, validityDuration?: number) =>
    post<{ token: CheckpointToken }>('/api/checkpoint-tokens/generate', { checkpointId, patrolSessionId, validityDuration }),
  validateToken: (token: string, checkpointId: string, patrolSessionId: string, scannerType: string, verificationMode: string) =>
    post<TokenValidationResult>('/api/checkpoint-tokens/validate', { token, checkpointId, patrolSessionId, scannerType, verificationMode }),

  // incidents
  incidents: (status?: string, guardId?: string) =>
    get<{ incidents: Incident[] }>(`/api/incidents${[status && `status=${status}`, guardId && `guardId=${guardId}`].filter(Boolean).length ? '?' + [status && `status=${status}`, guardId && `guardId=${guardId}`].filter(Boolean).join('&') : ''}`),
  updateIncident: (id: string, status: string) => patch(`/api/incidents/${id}`, { status }),

    // notifications
  notifications: (filter?: {
    category?: string
    priority?: string
    unread?: boolean
    archived?: boolean
    q?: string
    limit?: number
  }) => {
    const params = new URLSearchParams()
    if (filter?.category) params.set('category', filter.category)
    if (filter?.priority) params.set('priority', filter.priority)
    if (filter?.unread) params.set('unread', 'true')
    if (filter?.archived) params.set('archived', 'true')
    if (filter?.q) params.set('q', filter.q)
    if (filter?.limit) params.set('limit', String(filter.limit))
    const qs = params.toString()
    return get<{ notifications: AppNotification[]; counts: { total: number; unread: number; critical: number; archived: number } }>(
      `/api/notifications${qs ? '?' + qs : ''}`
    )
  },
  markRead: (id: string) => patch(`/api/notifications/${id}/read`),
  markAllRead: (ids?: string[]) => post<{ ok: boolean; marked: number }>('/api/notifications/read-all', { ids: ids ?? [] }),
  archiveNotification: (id: string) => patch(`/api/notifications/${id}/archive`),
  unarchiveNotification: (id: string) => patch(`/api/notifications/${id}/unarchive`),
  deleteNotification: (id: string) => del(`/api/notifications/${id}`),

    // emergency
  emergency: () => get<{ alerts: { id: string; guardId: string; guardName: string; lat: number; lng: number; accuracy: number; locationLabel: string | null; status: string; message: string | null; acknowledgedAt: string | null; resolvedAt: string | null; createdAt: string }[] }>('/api/emergency'),
  activateSOS: (body: { lat: number; lng: number; accuracy: number; locationLabel?: string; message?: string }) =>
    post<{ alert: { id: string } }>('/api/emergency', body),
  resolveEmergency: (guardId: string) => post('/api/emergency/resolve', { guardId }),
  resolveSOS: (id: string, status: string = 'RESOLVED') => patch(`/api/emergency/${id}`, { status }),

  // audit
  audit: () => get<{ logs: AuditLog[] }>('/api/audit'),

  // analytics
  analytics: () => get<{
    summary: { completionRate: number; verificationSuccessRate: number; missedRate: number; lateRate: number; avgDurationMin: number; incidentCount: number; complianceRate: number }
    sessions: { completed: number; withIssues: number; incomplete: number }
    verifications: { verified: number; rejected: number; flagged: number; missed: number; late: number; total: number }
    guardPerformance: { name: string; color: string; patrols: number; completed: number; checkpoints: number; incidents: number }[]
    daily: { date: string; patrols: number; incidents: number }[]
    incidentTypes: Record<string, number>
  }>('/api/analytics'),

  // announcements
  announcements: () => get<{ announcements: Announcement[] }>('/api/announcements'),
  createAnnouncement: (body: { title: string; body: string; audience: string }) => post('/api/announcements', body),

  // settings
  settings: () => get<{ settings: Record<string, string> }>('/api/settings'),
  updateSettings: (body: Record<string, string>) => patch('/api/settings', body),

  // users (admin only)
  users: () => get<{ users: UserSummary[] }>('/api/users'),
  createUser: (body: Record<string, unknown>) => post('/api/users', body),
  updateUser: (id: string, body: Record<string, unknown>) => patch(`/api/users/${id}`, body),
  deleteUser: (id: string) => del(`/api/users/${id}`),
  resetPassword: (id: string, password: string) => post(`/api/users/${id}/reset-password`, { password }),

    // notices (supervisor only) — email notices to faculty/department heads
  notices: () => get<{ notices: NoticeRecord[] }>('/api/notices'),
  createNotice: async (data: { title: string; description: string; document: File; recipientIds?: string[] }) => {
    const formData = new FormData()
    formData.append('title', data.title)
    formData.append('description', data.description)
    formData.append('document', data.document)
    if (data.recipientIds && data.recipientIds.length > 0) {
      data.recipientIds.forEach((id) => formData.append('recipientIds[]', id))
    }
    const res = await fetch('/api/notices', {
      method: 'POST',
      headers: authHeaders(),
      body: formData,
    })
    const json = await res.json().catch(() => null)
    if (!res.ok) throw new Error((json as { error?: string })?.error || `Failed to send notice: ${res.status}`)
    return json as { notice: NoticeRecord; sentTo: string[]; failed: string[]; errors: string[] }
  },

  // notice recipients (supervisor only) — manage faculty/department head email list
  noticeRecipients: () => get<{ recipients: NoticeRecipientRecord[] }>('/api/notice-recipients'),
  createNoticeRecipient: (body: { name: string; email: string; role: string; department?: string }) =>
    post<{ recipient: NoticeRecipientRecord }>('/api/notice-recipients', body),
  deleteNoticeRecipient: (id: string) => del<{ success: boolean }>(`/api/notice-recipients/${id}`),

  // schedule names (admin only) — manage the list of predefined schedule names
  scheduleNames: () => get<{ names: string[] }>('/api/schedule-names'),
  addScheduleName: (name: string) => post<{ names: string[] }>('/api/schedule-names', { name }),
  removeScheduleName: (name: string) => del<{ names: string[] }>(`/api/schedule-names?name=${encodeURIComponent(name)}`),
  renameScheduleName: (oldName: string, newName: string) =>
    patch<{ names: string[] }>('/api/schedule-names', { oldName, newName }),

  // schedule management — update and delete
  updateSchedule: (id: string, body: Record<string, unknown>) =>
    patch<{ schedule: any }>(`/api/schedules/${id}`, body),
  deleteSchedule: (id: string) => del<{ success: boolean }>(`/api/schedules/${id}`),

    // ─── Attendance & Duty Management ───────────────────────────────────────
  // Guard's own attendance dashboard data (duty status, shift, today, history)
  myAttendance: () => get<GuardAttendanceMe>('/api/attendance/me'),
  clockIn: () => post<{ attendance: any; dutyStatus: string }>('/api/attendance/clock-in', {}),
  clockOut: () => post<{ attendance: any; dutyStatus: string }>('/api/attendance/clock-out', {}),
  startBreak: () => post<{ break: any; dutyStatus: string }>('/api/attendance/break', { action: 'start' }),
  endBreak: () => post<{ break: any; dutyStatus: string }>('/api/attendance/break', { action: 'end' }),

  // Attendance records — guards see only their own (server-enforced)
  attendance: (filters?: { guardId?: string; date?: string; attendanceStatus?: string; shiftId?: string; q?: string }) => {
    const params = new URLSearchParams()
    if (filters?.guardId) params.set('guardId', filters.guardId)
    if (filters?.date) params.set('date', filters.date)
    if (filters?.attendanceStatus) params.set('attendanceStatus', filters.attendanceStatus)
    if (filters?.shiftId) params.set('shiftId', filters.shiftId)
    if (filters?.q) params.set('q', filters.q)
    const qs = params.toString()
    return get<{ records: AttendanceRecord[]; summary: any }>(`/api/attendance${qs ? '?' + qs : ''}`)
  },

  // Working shift definitions
  shifts: () => get<{ shifts: WorkShift[] }>('/api/shifts'),
  createShift: (body: { name: string; startTime: string; endTime: string; days?: string }) =>
    post<{ shift: WorkShift }>('/api/shifts', body),
  updateShift: (id: string, body: { name: string; startTime: string; endTime: string; days?: string }) =>
    patch<{ ok: boolean }>('/api/shifts', { id, ...body }),
  deleteShift: (id: string) => del<{ ok: boolean }>(`/api/shifts?id=${encodeURIComponent(id)}`),

  // Guard shift assignment (supervisor/admin)
  assignGuardShift: (guardId: string, workShiftId: string | null) =>
    patch<{ ok: boolean }>(`/api/guards/${guardId}`, { workShiftId }),

  // Leave records
  leaves: (guardId?: string) => get<{ leaves: LeaveRecord[] }>(`/api/leave${guardId ? `?guardId=${guardId}` : ''}`),
  createLeave: (body: { guardId: string; startDate: string; endDate: string; reason?: string }) =>
    post<{ leave: LeaveRecord }>('/api/leave', body),
  cancelLeave: (id: string) => del<{ ok: boolean }>(`/api/leave?id=${encodeURIComponent(id)}`),
}

export interface UserSummary {
  id: string
  email: string
  name: string
  role: string
  phone: string | null
  avatarColor: string
  status: string
  failedLogins: number
  lastLoginAt: string | null
  createdAt: string
  guard: { id: string; employeeId: string; rank: string; shift: string; supervisor: { id: string; name: string } | null; licenseNumber: string | null } | null
  supervisor: { id: string; department: string } | null
}

export interface NoticeRecord {
  id: string
  title: string
  description: string
  documentUrl: string
  documentName: string
  sentById: string
  sentByName: string
  recipientCount: number
  status: string  // SENT | PARTIAL | FAILED
  errorMessage: string | null
  createdAt: string
}

export interface NoticeRecipientRecord {
  id: string
  name: string
  email: string
  role: string  // FACULTY_HEAD | DEPARTMENT_HEAD
  department: string | null
  createdAt: string
}

// Re-export Verification type for the api.patrol return
import type { Verification } from './types'
