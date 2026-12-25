'use client'
import * as React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { CameraCapture } from './camera-capture'
import { BarcodeVerification } from './barcode-verification'
import { LiveMap } from './live-map'
import { GuardAvatar } from './guard-avatar'
import { StatusBadge, PriorityBadge } from './status-badges'
import { GuardAttendanceCard, GuardAttendanceHistory } from './attendance-guard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter,
} from '@/components/ui/sheet'
import {
  Home, MapPinned, History, Bell, User as UserIcon, Siren, Camera, CheckCircle2,
  ChevronRight, X, AlertTriangle, Wifi, BatteryMedium, Radio, Clock, ShieldCheck,
  Navigation, ChevronLeft, Plus, Activity, WifiOff, LogOut, Lock, MapPin, Phone,
  ScanLine, CheckSquare, FileCheck, ArrowRight,
  PackageX, Eye, Flame, CarFront, UserX, Wrench, MoreHorizontal,
  Camera as CameraIcon, Image as ImageIcon, Trash2, ShieldAlert, Send,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { safeFormat as format, safeDistanceToNow } from '@/lib/dates'
import { format as rawFormat } from 'date-fns'
import { toast } from 'sonner'
import type { Guard, Checkpoint, PatrolSession, IncidentType, AppNotification } from '@/lib/types'

type Tab = 'home' | 'patrol' | 'history' | 'notifications' | 'profile'

const SAFETY_CHECKLIST = [
  { q: 'Is the area clear of obstructions?', critical: true, issueOn: 'NO' as const, category: 'Obstruction' },
  { q: 'Is the emergency exit accessible?', critical: true, issueOn: 'NO' as const, category: 'Emergency Exit' },
  { q: 'Is the lighting functioning properly?', critical: false, issueOn: 'NO' as const, category: 'Lighting' },
  { q: 'Is the security equipment in normal condition?', critical: false, issueOn: 'NO' as const, category: 'Security Equipment' },
  { q: 'Is there any suspicious activity?', critical: true, issueOn: 'YES' as const, category: 'Suspicious Activity' },
  { q: 'Are there any safety hazards?', critical: true, issueOn: 'YES' as const, category: 'Safety Hazard' },
]

// ─── Nearest-location labelling for SOS alerts ─────────────────────────────
// SOS alerts are labelled with the nearest CHECKPOINT from the database —
// each checkpoint carries its own GPS coordinates (managed via the Checkpoints
// page). This module-level cache is synced from /api/checkpoints, so when an
// admin adds or moves a checkpoint, SOS labels use it automatically after
// the next sync. Nothing is hardcoded: if no checkpoint has coordinates yet,
// the label falls back to the raw GPS coordinates.
let cachedCheckpointLocations: { name: string; lat: number; lng: number }[] = []

function setCachedCheckpointLocations(list: { name: string; lat: number; lng: number }[]) {
  cachedCheckpointLocations = (list || []).filter(
    (l) => Number.isFinite(l.lat) && Number.isFinite(l.lng)
  )
}

// Keeps the nearest-checkpoint cache in sync with the database.
function useCheckpointLocationsSync() {
  const { data } = useQuery({ queryKey: ['checkpoints'], queryFn: () => api.checkpoints(), staleTime: 60000 })
  React.useEffect(() => {
    if (data?.checkpoints) setCachedCheckpointLocations(data.checkpoints)
  }, [data])
}

// Returns the nearest checkpoint name + distance for the given coordinates.
// Uses calcDistance (Haversine) which is defined later in this file.
// Returns null when no checkpoint has GPS coordinates configured yet.
function getNearestLocation(lat: number, lng: number): { name: string; distance: number } | null {
  if (cachedCheckpointLocations.length === 0) return null
  let nearest = cachedCheckpointLocations[0]
  let minDist = calcDistance(lat, lng, nearest.lat, nearest.lng)
  for (const loc of cachedCheckpointLocations) {
    const d = calcDistance(lat, lng, loc.lat, loc.lng)
    if (d < minDist) {
      minDist = d
      nearest = loc
    }
  }
  return { name: nearest.name, distance: Math.round(minDist) }
}

// Builds the SOS location label: nearest checkpoint when available,
// otherwise the raw GPS coordinates. Never hardcoded.
function buildLocationLabel(lat: number, lng: number): string {
  const nearest = getNearestLocation(lat, lng)
  if (nearest) return `${nearest.name} (~${nearest.distance}m)`
  return `GPS ${lat.toFixed(6)}, ${lng.toFixed(6)}`
}

export function GuardMode({ onClose, onSignOut, onSOS, initialGuardId }: { onClose?: () => void; onSignOut?: () => void; onSOS?: (data: { guardId: string; guardName: string; lat: number; lng: number; accuracy: number; locationLabel?: string; message?: string }) => void; initialGuardId?: string | null }) {
  const [tab, setTab] = React.useState<Tab>('home')
  const [guardId, setGuardId] = React.useState<string | null>(initialGuardId ?? null)
  const qc = useQueryClient()

  // Simulator mode = supervisor/admin previewing the guard app (no real guard
  // session). Attendance actions are only enabled for real guard accounts.
  const simulated = !initialGuardId

  // Sync checkpoint locations from the database (used for SOS nearest-checkpoint labels)
  useCheckpointLocationsSync()

  const { data: guardsData } = useQuery({ queryKey: ['guards'], queryFn: api.guards })
  const guards = guardsData?.guards ?? []
  React.useEffect(() => {
    // Only auto-select a guard in simulator mode (admin/supervisor preview)
    // When a real guard is logged in, initialGuardId is set and we use that
    if (!guardId && !initialGuardId && guards.length) {
      const onPatrol = guards.find((g) => g.status === 'ON_PATROL')
      setGuardId(onPatrol?.id ?? guards[0].id)
    }
  }, [guards, guardId, initialGuardId])

  const guard = guards.find((g) => g.id === guardId) ?? null

  // Active patrol for this guard
  const { data: activeData } = useQuery({
    queryKey: ['patrols', 'active', guardId],
    queryFn: () => api.patrols(guardId ?? undefined, 'ACTIVE'),
    enabled: !!guardId,
  })
  const activeSession = activeData?.sessions?.[0] ?? null

  // Full session detail (for checkpoints + verifications)
  const { data: sessionData, refetch: refetchSession } = useQuery({
    queryKey: ['patrol', activeSession?.id],
    queryFn: () => api.patrol(activeSession!.id),
    enabled: !!activeSession,
  })
  const fullSession = sessionData?.session ?? null

  // Schedules for this guard
  const { data: schedData } = useQuery({ queryKey: ['schedules'], queryFn: api.schedules })
  const mySchedules = (schedData?.schedules ?? []).filter((s) => s.guardId === guardId)

  // History
  const { data: historyData } = useQuery({
    queryKey: ['patrols', 'all', guardId],
    queryFn: () => api.patrols(guardId ?? undefined),
    enabled: !!guardId,
  })
  const history = (historyData?.sessions ?? []).filter((s) => s.status !== 'ACTIVE')

  // Notifications
  const { data: notifData } = useQuery({ queryKey: ['notifications'], queryFn: api.notifications })
  const notifications = notifData?.notifications ?? []

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-0 sm:p-6 backdrop-blur-sm">
      {/* Close button — only shown when opened from the supervisor dashboard */}
      {onClose && (
        <button onClick={onClose} className="absolute right-4 top-4 z-50 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:right-6 sm:top-6">
          <X className="h-5 w-5" />
        </button>
      )}

      {/* Phone frame */}
      <div className="relative flex h-full w-full max-w-[420px] flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 sm:h-[860px] sm:max-h-[92vh] sm:rounded-[2.5rem] sm:border-8 sm:border-slate-800/80 sm:shadow-2xl glass">
        {/* Notch (desktop only) */}
        <div className="absolute left-1/2 top-0 z-30 hidden h-6 w-32 -translate-x-1/2 rounded-b-2xl bg-slate-800 sm:block" />

        {/* Status bar — hidden on mobile (phone's real status bar is visible), shown on desktop preview */}
        <div className="hidden sm:block">
          <PhoneStatusBar guard={guard} />
        </div>

        {/* Guard selector — only in simulator mode (admin/supervisor preview), hidden for real guards */}
        {!initialGuardId && (
        <div className="glass flex items-center gap-2 border-b border-white/10 dark:border-white/5 bg-white/5 px-4 py-2">
          <span className="text-xs font-medium text-muted-foreground">Simulating as:</span>
          <Select value={guardId ?? ''} onValueChange={setGuardId}>
            <SelectTrigger className="h-8 flex-1 text-xs"><SelectValue placeholder="Select guard" /></SelectTrigger>
            <SelectContent>
              {guards.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  <span className="flex items-center gap-2">
                    <span className={cn('h-1.5 w-1.5 rounded-full', g.status === 'ON_PATROL' ? 'bg-violet-500' : g.status === 'ON_DUTY' ? 'bg-sky-500' : 'bg-slate-300')} />
                    {g.name} · {g.status.replace(/_/g, ' ').toLowerCase()}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        )}

        {/* Content */}
        <div className="relative flex-1 overflow-hidden">
          <ScrollArea className="h-full">
            <div className="p-4 pb-24">
              {tab === 'home' && guard && (
                <GuardHome
                  guard={guard}
                  simulated={simulated}
                  activeSession={activeSession}
                  fullSession={fullSession}
                  mySchedules={mySchedules}
                  notifications={notifications}
                  history={history}
                  onStartPatrol={() => setTab('patrol')}
                  onNavigate={(t) => setTab(t)}
                  onSOS={onSOS}
                />
              )}
              {tab === 'patrol' && guard && (
                <GuardPatrol
                  guard={guard}
                  activeSession={activeSession}
                  fullSession={fullSession}
                  mySchedules={mySchedules}
                  onSOS={onSOS}
                  onSessionChanged={() => { refetchSession(); qc.invalidateQueries({ queryKey: ['patrols'] }) }}
                />
              )}
              {tab === 'history' && guard && (
                <GuardHistoryTabs guardId={guard.id} sessions={history} simulated={simulated} />
              )}
              {tab === 'notifications' && <GuardNotifications notifications={notifications} />}
              {tab === 'profile' && guard && <GuardProfile guard={guard} onSignOut={onSignOut} />}
            </div>
          </ScrollArea>
        </div>

        {/* Bottom nav */}
        <nav className="glass flex items-center justify-around border-t border-white/10 dark:border-white/5 bg-slate-900/80 px-2 py-1.5 backdrop-blur-xl">
          <NavBtn icon={Home} label="Home" active={tab === 'home'} onClick={() => setTab('home')} />
          <NavBtn icon={MapPinned} label="Patrol" active={tab === 'patrol'} onClick={() => setTab('patrol')} badge={activeSession ? 'active' : undefined} />
          <NavBtn icon={History} label="History" active={tab === 'history'} onClick={() => setTab('history')} />
          <NavBtn icon={Bell} label="Alerts" active={tab === 'notifications'} onClick={() => setTab('notifications')} badge={notifications.filter((n) => !n.read).length > 0 ? String(notifications.filter((n) => !n.read).length) : undefined} />
          <NavBtn icon={UserIcon} label="Profile" active={tab === 'profile'} onClick={() => setTab('profile')} />
        </nav>
      </div>
    </div>
  )
}

// ─── Phone status bar ───────────────────────────────────────────────────────
function PhoneStatusBar({ guard }: { guard: Guard | null }) {
  const [time, setTime] = React.useState('')
  const [online, setOnline] = React.useState(typeof navigator !== 'undefined' ? navigator.onLine : true)
  React.useEffect(() => {
    const tick = () => setTime(rawFormat(new Date(), 'HH:mm'))
    tick()
    const i = setInterval(tick, 30000)
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { clearInterval(i); window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return (
    <div className="flex items-center justify-between bg-slate-900 px-5 py-1.5 text-[11px] font-medium text-white">
      <span>{time}</span>
      <div className="flex items-center gap-1.5">
        {online ? (
          <span className="flex items-center gap-0.5 text-violet-400"><Wifi className="h-3 w-3" /></span>
        ) : (
          <span className="flex items-center gap-0.5 text-amber-400"><WifiOff className="h-3 w-3" />Offline</span>
        )}
        {guard?.batteryLevel != null && (
          <span className="flex items-center gap-0.5"><BatteryMedium className="h-3 w-3" />{guard.batteryLevel}%</span>
        )}
      </div>
    </div>
  )
}

// ─── Emergency Banner with auto-timeout ─────────────────────────────────────
// Shows the emergency alert with a 5-minute countdown. After 5 minutes OR when
// the guard clicks "I'm Safe", it calls the resolve API to clear the emergency
// status and restore the guard's normal status.
const EMERGENCY_TIMEOUT_SECONDS = 300 // 5 minutes

function EmergencyBanner({ guardId, guardName }: { guardId: string; guardName: string }) {
  const qc = useQueryClient()
  const [secondsLeft, setSecondsLeft] = React.useState(EMERGENCY_TIMEOUT_SECONDS)
  const [resolving, setResolving] = React.useState(false)

  const resolve = async (reason: 'manual' | 'auto') => {
    if (resolving) return
    setResolving(true)
    try {
      await api.resolveEmergency(guardId)
      toast.success(reason === 'auto' ? 'Emergency auto-cleared after 5 minutes' : 'Emergency cleared — you are marked safe')
      qc.invalidateQueries({ queryKey: ['guards'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      qc.invalidateQueries({ queryKey: ['notifications'] })
    } catch (e: any) {
      toast.error(e.message || 'Failed to clear emergency')
      setResolving(false)
    }
  }

  React.useEffect(() => {
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval)
          resolve('auto')
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(interval)
  }, [])

  const mins = Math.floor(secondsLeft / 60)
  const secs = secondsLeft % 60
  const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  const isUrgent = secondsLeft <= 60 // last minute — blink faster

  return (
    <div className={cn(
      'rounded-xl border border-rose-500/50 bg-rose-500/15 px-3 py-2.5 text-xs text-rose-600 dark:text-rose-300',
      isUrgent ? 'animate-pulse' : ''
    )}>
      <div className="flex items-center gap-2">
        <Siren className="h-4 w-4 shrink-0" />
        <div className="flex-1">
          <p><strong>EMERGENCY ACTIVE</strong> — Supervisor has been notified.</p>
          <p className="mt-0.5 text-[10px] text-rose-500/80 dark:text-rose-300/80">
            Auto-clearing in <strong className="font-mono text-rose-600 dark:text-rose-300">{timeStr}</strong>
          </p>
        </div>
      </div>
      <button
        onClick={() => resolve('manual')}
        disabled={resolving}
        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 py-1.5 text-[11px] font-bold text-rose-600 dark:text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-50"
      >
        {resolving ? (
          <><div className="h-3 w-3 animate-spin rounded-full border-2 border-rose-300 border-t-rose-600" /> Clearing...</>
        ) : (
          <><ShieldCheck className="h-3.5 w-3.5" /> I'm Safe — Clear Emergency</>
        )}
      </button>
    </div>
  )
}

function NavBtn({ icon: Icon, label, active, onClick, badge }: {
  icon: React.ComponentType<{ className?: string }>; label: string; active: boolean; onClick: () => void; badge?: string
}) {
  return (
    <button onClick={onClick} className={cn('relative flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1.5 transition-all', active && 'bg-violet-500/10')}>
      {active && <span className="absolute -top-px h-0.5 w-8 rounded-full bg-violet-500" />}
      <div className="relative">
        <Icon className={cn('h-5 w-5 transition-colors', active ? 'text-violet-500' : 'text-slate-400 dark:text-slate-500')} />
        {badge && (
          <span className={cn('absolute -right-2 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 text-[8px] font-bold', badge === 'active' ? 'bg-violet-500 text-white' : 'bg-rose-500 text-white')}>{badge}</span>
        )}
      </div>
      <span className={cn('text-[9px] font-medium transition-colors', active ? 'text-violet-500' : 'text-slate-400 dark:text-slate-500')}>{label}</span>
    </button>
  )
}

// ─── Home screen ────────────────────────────────────────────────────────────
function GuardHome({ guard, simulated, activeSession, fullSession, mySchedules, notifications, history, onStartPatrol, onNavigate, onSOS }: {
  guard: Guard
  simulated: boolean
  activeSession: PatrolSession | null
  fullSession: any
  mySchedules: any[]
  notifications: AppNotification[]
  history: PatrolSession[]
  onStartPatrol: () => void
  onNavigate: (tab: Tab) => void
  onSOS?: (data: { guardId: string; guardName: string; lat: number; lng: number; accuracy: number; locationLabel?: string; message?: string }) => void
}) {
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good Morning' : hour < 18 ? 'Good Afternoon' : 'Good Evening'

  // Patrol progress calculations
  const completed = fullSession?.checkpoints?.filter((c: any) => c.verification && (c.verification.status === 'VERIFIED' || c.verification.status === 'FLAGGED')).length ?? activeSession?.completedCount ?? 0
  const total = fullSession?.checkpoints?.length ?? activeSession?.totalCheckpoints ?? 0
  const progress = total ? Math.round((completed / total) * 100) : 0
  const remaining = total - completed
  const nextCheckpoint = fullSession?.checkpoints?.find((c: any) => !c.verification || c.verification.status === 'PENDING' || c.verification.status === 'REJECTED')

  // Online status
  const [online, setOnline] = React.useState(typeof navigator !== 'undefined' ? navigator.onLine : true)
  React.useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  // Notifications
  const unreadCount = notifications.filter((n) => !n.read).length
  const priorityAlerts = notifications
    .filter((n) => !n.read && (n.priority === 'CRITICAL' || n.priority === 'HIGH'))
    .slice(0, 2)

  // Recent activity from patrol history
  const recentActivity = [...history]
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    .slice(0, 3)

  // Upcoming schedules (future only, sorted, max 3)
  const now = new Date()
  const upcomingSchedules = mySchedules
    .filter((s) => new Date(s.startTime) > now)
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
    .slice(0, 3)

  // Duty status config
  const dutyConfig: Record<string, { label: string; color: string; bg: string; dot: string }> = {
    ON_PATROL: { label: 'On Patrol', color: 'text-violet-400', bg: 'bg-violet-500/15', dot: 'bg-violet-500' },
    ON_DUTY: { label: 'On Duty', color: 'text-sky-400', bg: 'bg-sky-500/15', dot: 'bg-sky-500' },
    OFF_DUTY: { label: 'Off Duty', color: 'text-slate-400', bg: 'bg-slate-500/15', dot: 'bg-slate-400' },
    EMERGENCY: { label: 'Emergency', color: 'text-rose-400', bg: 'bg-rose-500/15', dot: 'bg-rose-500' },
  }
  const duty = dutyConfig[guard.status] ?? dutyConfig.OFF_DUTY

  return (
    <div className="space-y-3">
      {/* Offline banner */}
      {!online && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span><strong>Offline Mode.</strong> Records sync when connection returns.</span>
        </div>
      )}

      {/* Emergency banner */}
      {guard.status === 'EMERGENCY' && (
        <EmergencyBanner guardId={guard.id} guardName={guard.name} />
      )}

      {/* ─── Header ──────────────────────────────────────────── */}
      <div className="flex items-center justify-end sm:justify-between">
        <div className="hidden items-center gap-2 sm:flex">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-violet-600 shadow-lg shadow-violet-500/30">
            <ShieldCheck className="h-4 w-4 text-white" strokeWidth={2.5} />
          </div>
          <div className="leading-tight">
            <p className="text-sm font-bold text-foreground">PatrolTrack</p>
            <p className="text-[9px] text-muted-foreground/70">Security Guard Patrol System</p>
          </div>
        </div>
        <button
          onClick={() => onNavigate('notifications')}
          className="relative flex h-9 w-9 items-center justify-center rounded-lg glass border border-white/10 bg-white/5 transition-colors hover:border-violet-500/30"
        >
          <Bell className="h-4 w-4 text-muted-foreground" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
              {unreadCount}
            </span>
          )}
        </button>
      </div>

      {/* ─── Profile + Duty Status ───────────────────────────── */}
      <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-violet-900/60 p-4">
        <div className="flex items-center gap-3">
          <div className="relative">
            <GuardAvatar name={guard.name} color={guard.avatarColor} size="md" />
            <span className={cn('absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-slate-900', duty.dot)} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-violet-300">{greeting}</p>
            <p className="truncate text-base font-bold text-white">{guard.name}</p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className={cn('text-[11px] font-semibold', duty.color)}>{duty.label}</span>
              {guard.shift && <span className="text-[10px] text-slate-400">· {guard.shift} shift</span>}
            </div>
          </div>
        </div>
      </div>

      {/* ─── Attendance (Clock In / Out / Break) ───────────── */}
      <GuardAttendanceCard guardId={guard.id} simulated={simulated} />

      {/* ─── Current Patrol Card (most prominent) ────────────── */}
      {activeSession ? (
        <button
          onClick={onStartPatrol}
          className="block w-full overflow-hidden rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-900/30 via-slate-900/40 to-slate-900/30 p-4 text-left transition-all hover:border-violet-500/50 active:scale-[0.98]"
        >
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">Current Patrol</p>
            <span className="flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[9px] font-bold text-violet-600 dark:text-violet-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-500" />
              IN PROGRESS
            </span>
          </div>
          <p className="mt-2 text-lg font-bold text-foreground">{activeSession.routeName}</p>
          <p className="text-xs text-muted-foreground">Started {safeDistanceToNow(activeSession.startedAt)}</p>
          {/* Progress */}
          <div className="mt-3">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Checkpoint Progress</span>
              <span className="font-bold text-foreground">{completed} / {total}</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet-500 to-violet-400 transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground">
              <span><span className="font-semibold text-violet-400">{completed}</span> Done</span>
              <span><span className="font-semibold text-foreground">{remaining}</span> Remaining</span>
              {nextCheckpoint && (
                <span>Next: <span className="font-semibold text-foreground">{nextCheckpoint.code}</span></span>
              )}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-violet-500 py-2.5 text-sm font-bold text-white">
            <Navigation className="h-4 w-4" /> Continue Patrol →
          </div>
        </button>
      ) : (
        <div className="glass rounded-2xl border border-white/10 bg-white/5 p-4 text-center">
          <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-white/5">
            <MapPinned className="h-5 w-5 text-muted-foreground/50" />
          </div>
          <p className="text-sm font-semibold text-foreground">No Active Patrol</p>
          <p className="mt-1 text-xs text-muted-foreground">Check your upcoming schedules below.</p>
          <button onClick={onStartPatrol} className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-violet-600 py-2.5 text-sm font-bold text-white transition-all hover:bg-violet-500 active:scale-[0.98]">
            <Plus className="h-4 w-4" /> Start Patrol
          </button>
        </div>
      )}

      {/* ─── Quick Actions ───────────────────────────────────── */}
      <div>
        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Quick Actions</p>
        <div className="grid grid-cols-4 gap-2">
          <QuickAction icon={Camera} label="Scan" onClick={() => onNavigate('patrol')} accent="violet" />
          <QuickAction icon={AlertTriangle} label="Report" onClick={() => onNavigate('patrol')} accent="amber" />
          <QuickAction icon={CheckCircle2} label="Checklist" onClick={() => onNavigate('patrol')} accent="sky" />
          <QuickAction icon={Phone} label="Contact" onClick={() => onNavigate('profile')} accent="emerald" />
        </div>
      </div>

      {/* ─── Priority Alerts (only when alerts exist) ────────── */}
      {priorityAlerts.length > 0 && (
        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Priority Alerts</p>
          <div className="space-y-2">
            {priorityAlerts.map((n) => (
              <button
                key={n.id}
                onClick={() => onNavigate('notifications')}
                className="glass flex w-full items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-left transition-all hover:border-amber-500/50 active:scale-[0.98]"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15">
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-foreground">{n.title}</p>
                  <p className="line-clamp-1 text-[10px] text-muted-foreground">{n.message}</p>
                </div>
                <span className="shrink-0 text-[10px] font-medium text-amber-600 dark:text-amber-400">View →</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ─── Upcoming Schedules ──────────────────────────────── */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Upcoming Schedules</p>
          <button onClick={() => onNavigate('patrol')} className="text-[10px] font-medium text-violet-600 dark:text-violet-400">View All →</button>
        </div>
        {upcomingSchedules.length === 0 ? (
          <div className="glass rounded-xl border border-white/10 bg-white/5 p-3 text-center">
            <p className="text-xs text-muted-foreground/70">No upcoming schedules.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {upcomingSchedules.map((s) => (
              <div key={s.id} className="glass flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                {/* Date block */}
                <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg bg-violet-500/10">
                  <p className="text-[9px] font-bold uppercase text-violet-400">{format(s.startTime, 'MMM')}</p>
                  <p className="text-base font-bold leading-none text-violet-600 dark:text-violet-300">{format(s.startTime, 'dd')}</p>
                </div>
                {/* Schedule details */}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{s.name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{s.routeName}</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground/70">{format(s.startTime, 'HH:mm')} – {format(s.endTime, 'HH:mm')}</p>
                </div>
                <PriorityBadge priority={s.priority} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ─── Recent Activity ─────────────────────────────────── */}
      {recentActivity.length > 0 && (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Recent Activity</p>
            <button onClick={() => onNavigate('history')} className="text-[10px] font-medium text-violet-600 dark:text-violet-400">View All →</button>
          </div>
          <div className="space-y-2">
            {recentActivity.map((s) => {
              const isCompleted = s.status === 'COMPLETED'
              const isIncomplete = s.status === 'INCOMPLETE'
              return (
                <div key={s.id} className="glass flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                    isCompleted ? 'bg-violet-500/15' : isIncomplete ? 'bg-rose-500/15' : 'bg-slate-500/15'
                  )}>
                    {isCompleted ? <CheckCircle2 className="h-4 w-4 text-violet-500" /> :
                     isIncomplete ? <X className="h-4 w-4 text-rose-500" /> :
                     <Activity className="h-4 w-4 text-slate-400" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-foreground">
                      {isCompleted ? 'Patrol Completed' : isIncomplete ? 'Patrol Incomplete' : s.status.replace(/_/g, ' ')}
                    </p>
                    <p className="truncate text-[10px] text-muted-foreground">{s.routeName}</p>
                  </div>
                  <span className="shrink-0 text-[10px] text-muted-foreground/70">{format(s.startedAt, 'HH:mm')}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ─── SOS / Emergency ─────────────────────────────────── */}
      {onSOS && (
        <SOSButton guard={guard} onSOS={onSOS} />
      )}
    </div>
  )
}

// ─── Quick Action button ─────────────────────────────────────────────────────
function QuickAction({ icon: Icon, label, onClick, accent }: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  onClick: () => void
  accent: 'violet' | 'amber' | 'sky' | 'emerald'
}) {
  const accentColors: Record<string, string> = {
    violet: 'text-violet-400 bg-violet-500/10',
    amber: 'text-amber-400 bg-amber-500/10',
    sky: 'text-sky-400 bg-sky-500/10',
    emerald: 'text-emerald-400 bg-emerald-500/10',
  }
  return (
    <button
      onClick={onClick}
      className="glass flex flex-col items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 p-2.5 transition-all hover:border-violet-500/30 active:scale-95"
    >
      <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg', accentColors[accent])}>
        <Icon className="h-4 w-4" />
      </div>
      <span className="text-[10px] font-medium text-muted-foreground">{label}</span>
    </button>
  )
}

// ─── Patrol screen ──────────────────────────────────────────────────────────
function GuardPatrol({ guard, activeSession, fullSession, mySchedules, onSessionChanged, onSOS }: {
  guard: Guard; activeSession: PatrolSession | null; fullSession: any; mySchedules: any[]; onSessionChanged: () => void; onSOS?: (data: { guardId: string; guardName: string; lat: number; lng: number; accuracy: number; locationLabel?: string; message?: string }) => void
}) {
  const qc = useQueryClient()
  const [capturing, setCapturing] = React.useState<string | null>(null)
  const [showIncident, setShowIncident] = React.useState(false)
  const [detailCheckpoint, setDetailCheckpoint] = React.useState<string | null>(null)

  // Find the guard's next scheduled patrol
  const now = new Date()
  const upcomingSchedule = mySchedules
    .filter((s) => s.status === 'SCHEDULED' || s.status === 'IN_PROGRESS')
    .filter((s) => new Date(s.startTime) <= new Date(now.getTime() + 2 * 60 * 60 * 1000))
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())[0]

  // Patrol start/stop mutations
  const startMutation = useMutation({
    mutationFn: () => {
      if (upcomingSchedule) {
        return api.startPatrol({ routeId: upcomingSchedule.routeId, guardId: guard.id, scheduleId: upcomingSchedule.id })
      }
      return api.startPatrol({ routeId: '', guardId: guard.id })
    },
    onSuccess: () => {
      toast.success('Patrol started — GPS tracking active')
      onSessionChanged()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const endMutation = useMutation({
    mutationFn: () => api.endPatrol(activeSession!.id, {}),
    onSuccess: () => {
      toast.success('Patrol ended — report generated')
      onSessionChanged()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // Checkpoint data
  const checkpoints = (fullSession?.checkpoints ?? []) as (Checkpoint & { verification: any })[]
  const completed = checkpoints.filter((c) => c.verification && (c.verification.status === 'VERIFIED' || c.verification.status === 'FLAGGED')).length
  const total = checkpoints.length
  const progress = total ? Math.round((completed / total) * 100) : 0
  const nextCheckpoint = checkpoints.find((c) => !c.verification || (c.verification.status !== 'VERIFIED' && c.verification.status !== 'FLAGGED'))
  const remaining = total - completed

  // Elapsed duration (updates every 30 seconds)
  const [elapsed, setElapsed] = React.useState('')
  React.useEffect(() => {
    if (!activeSession) return
    const update = () => {
      const start = new Date(activeSession.startedAt)
      const diff = Date.now() - start.getTime()
      if (diff < 0) { setElapsed('0m'); return }
      const hours = Math.floor(diff / 3600000)
      const mins = Math.floor((diff % 3600000) / 60000)
      setElapsed(hours > 0 ? `${hours}h ${mins}m` : `${mins}m`)
    }
    update()
    const timer = setInterval(update, 30000)
    return () => clearInterval(timer)
  }, [activeSession])

  // ─── Empty state: no active patrol ──────────────────────────────────────────
  if (!activeSession) {
    return (
      <div className="space-y-4">
        {upcomingSchedule ? (
          <>
            <p className="text-base font-semibold text-foreground">Ready to Start Patrol</p>
            <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-4">
              <p className="text-sm font-bold text-foreground">{upcomingSchedule.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">{upcomingSchedule.routeName}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground/70">{upcomingSchedule.checkpointCount} checkpoints assigned</p>
              {upcomingSchedule.instructions && (
                <p className="mt-2 rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-700 dark:text-amber-300">📋 {upcomingSchedule.instructions}</p>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Tap "Start Patrol" to begin. GPS tracking will activate automatically and your assigned checkpoints will appear.</p>
            <Button onClick={() => startMutation.mutate()} disabled={startMutation.isPending} className="w-full bg-violet-600 hover:bg-violet-700">
              {startMutation.isPending ? (
                <><svg className="mr-1.5 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg> Starting...</>
              ) : (
                <><Plus className="mr-1.5 h-4 w-4" /> Start Patrol</>
              )}
            </Button>
          </>
        ) : (
          <>
            <p className="text-base font-semibold text-foreground">No Scheduled Patrol</p>
            <p className="text-sm text-muted-foreground">You have no scheduled patrol right now. Please wait for your supervisor to assign a schedule.</p>
          </>
        )}
        <Button variant="outline" onClick={() => setShowIncident(true)} className="w-full">
          <AlertTriangle className="mr-1.5 h-4 w-4" /> Report Incident
        </Button>
        <IncidentSheet open={showIncident} onOpenChange={setShowIncident} guardId={guard.id} sessionId={null} guardName={guard.name} />
      </div>
    )
  }

  // Find the schedule that matches this patrol for instructions
  const patrolSchedule = mySchedules.find((s) => s.id === activeSession.scheduleId)

  return (
    <div className="space-y-3">
      {/* ─── Compact SOS ──────────────────────────────────────── */}
      <SOSButton guard={guard} onSOS={onSOS} />

      {/* ─── Active Patrol Summary ────────────────────────────── */}
      <div className="overflow-hidden rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-900/30 via-slate-900/40 to-slate-900/30 p-4">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">Active Patrol</p>
          <span className="flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[9px] font-bold text-violet-600 dark:text-violet-400">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-500" />
            IN PROGRESS
          </span>
        </div>
        <p className="mt-2 text-lg font-bold text-foreground">{activeSession.routeName}</p>
        <div className="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1"><Clock className="h-3 w-3" /> Started {format(activeSession.startedAt, 'HH:mm')}</span>
          <span className="flex items-center gap-1"><Activity className="h-3 w-3" /> {elapsed} elapsed</span>
          <span className="flex items-center gap-1"><Radio className="h-3 w-3 text-violet-500" /> GPS</span>
        </div>

        {/* Progress */}
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Patrol Progress</span>
            <span className="font-bold text-foreground">{completed} / {total}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-violet-400 transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
            <span><span className="font-semibold text-violet-400">{completed}</span> Completed</span>
            <span><span className="font-semibold text-foreground">{remaining}</span> Remaining</span>
            {nextCheckpoint && <span>Next: <span className="font-semibold text-foreground">{nextCheckpoint.code}</span></span>}
          </div>
        </div>
      </div>

      {/* ─── Checkpoint Timeline ──────────────────────────────── */}
      <div>
        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Checkpoint Journey</p>
        <div className="relative">
          {checkpoints.map((c, idx) => {
            const v = c.verification
            const isDone = v && (v.status === 'VERIFIED' || v.status === 'FLAGGED')
            const isNext = nextCheckpoint?.id === c.id
            const isLocked = !isDone && !isNext
            const isLast = idx === checkpoints.length - 1

            return (
              <div key={c.id} className="relative flex gap-3 pb-3">
                {/* Timeline line */}
                {!isLast && (
                  <div className={cn(
                    'absolute left-[15px] top-8 h-[calc(100%-12px)] w-0.5',
                    isDone ? 'bg-violet-500/40' : 'bg-white/10'
                  )} />
                )}

                {/* Timeline indicator */}
                <div className={cn(
                  'relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-all',
                  isDone
                    ? 'bg-violet-500 text-white'
                    : isNext
                      ? 'bg-gradient-to-br from-violet-500 to-violet-600 text-white shadow-lg shadow-violet-500/30 ring-4 ring-violet-500/20'
                      : 'glass border border-white/10 bg-white/5 text-muted-foreground/50'
                )}>
                  {isDone ? <CheckCircle2 className="h-4 w-4" /> : isLocked ? <Lock className="h-3 w-3" /> : c.sequence}
                </div>

                {/* Checkpoint card */}
                <div className={cn(
                  'min-w-0 flex-1 rounded-xl border p-3 transition-all',
                  isDone
                    ? 'glass border-violet-500/20 bg-violet-500/5'
                    : isNext
                      ? 'border-violet-500/50 bg-violet-500/10'
                      : 'glass border-white/5 bg-white/[0.02] opacity-60'
                )}>
                  {/* Completed checkpoint */}
                  {isDone ? (
                    <button onClick={() => setDetailCheckpoint(c.id)} className="block w-full text-left">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">{c.code} · {c.name}</p>
                          <p className="mt-0.5 text-[10px] text-muted-foreground/70">
                            {v?.status === 'FLAGGED' ? '⚠ Flagged for Review' : '✓ Verified'}
                            {' · '}{format(v.capturedAt, 'HH:mm')}
                            {v?.elapsedTimeSec != null && (
                              <span className="ml-1 text-muted-foreground/50">· {v.elapsedTimeSec}s from previous</span>
                            )}
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
                      </div>
                    </button>
                  ) : isNext ? (
                    /* Next checkpoint — highlighted */
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-violet-500 px-2 py-0.5 text-[9px] font-bold text-white uppercase tracking-wider">Next Checkpoint</span>
                      </div>
                      <p className="mt-1.5 text-sm font-bold text-foreground">{c.code} · {c.name}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">Scan the checkpoint barcode to begin verification</p>
                      <button
                        onClick={() => setCapturing(c.id)}
                        className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-violet-500 py-2.5 text-sm font-bold text-white transition-all hover:from-violet-500 hover:to-violet-400 active:scale-[0.98]"
                      >
                        <Camera className="h-4 w-4" /> Scan Checkpoint
                      </button>
                    </div>
                  ) : (
                    /* Upcoming / locked checkpoint */
                    <div>
                      <p className="truncate text-sm font-medium text-muted-foreground">{c.code} · {c.name}</p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground/50">
                        {isLocked ? '🔒 Complete previous checkpoint first' : 'Upcoming'}
                      </p>
                    </div>
                  )}

                  {/* Notes preview for completed checkpoints */}
                  {isDone && v?.notes && (
                    <p className="mt-1.5 line-clamp-1 rounded bg-white/5 px-2 py-1 text-[10px] text-muted-foreground/70">📝 {v.notes}</p>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* ─── Patrol Instructions ──────────────────────────────── */}
      {patrolSchedule?.instructions && (
        <div className="glass rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
          <div className="flex items-start gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/15">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-500" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-foreground">Patrol Reminder</p>
              <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{patrolSchedule.instructions}</p>
            </div>
          </div>
        </div>
      )}

      {/* ─── Actions ──────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => setShowIncident(true)} className="border-amber-500/30 text-amber-600 hover:bg-amber-500/10">
          <AlertTriangle className="mr-1.5 h-4 w-4" /> Report Incident
        </Button>
        <Button onClick={() => endMutation.mutate()} disabled={endMutation.isPending} className="bg-slate-800 hover:bg-slate-900 dark:bg-slate-700">
          <CheckCircle2 className="mr-1.5 h-4 w-4" /> {endMutation.isPending ? 'Ending...' : 'End Patrol'}
        </Button>
      </div>

      {/* ─── Capture sheet (barcode → photo → checklist → review → submit) ─── */}
      <CheckpointCaptureSheet
        open={!!capturing}
        onOpenChange={(o) => !o && setCapturing(null)}
        checkpoint={checkpoints.find((c) => c.id === capturing) ?? null}
        sessionId={activeSession.id}
        guardName={guard.name}
        patrolName={activeSession.routeName}
        nextCheckpoint={checkpoints.find((c) => c.id !== capturing && (!c.verification || (c.verification.status !== 'VERIFIED' && c.verification.status !== 'FLAGGED')) && checkpoints.findIndex((cp) => cp.id === c.id) > checkpoints.findIndex((cp) => cp.id === capturing)) ?? null}
        completedCount={completed}
        totalCount={total}
        onSubmitted={() => {
          setCapturing(null)
          onSessionChanged()
        }}
      />

      {/* ─── Checkpoint detail sheet ──────────────────────────── */}
      <CheckpointDetailSheet
        checkpoint={checkpoints.find((c) => c.id === detailCheckpoint) ?? null}
        open={!!detailCheckpoint}
        onOpenChange={(o) => !o && setDetailCheckpoint(null)}
      />

      {/* ─── Incident sheet ────────────────────────────────────── */}
      <IncidentSheet open={showIncident} onOpenChange={setShowIncident} guardId={guard.id} sessionId={activeSession.id} guardName={guard.name} patrolName={activeSession.routeName} />
    </div>
  )
}

// ─── Checkpoint Detail Sheet ──────────────────────────────────────────────────
function CheckpointDetailSheet({ checkpoint, open, onOpenChange }: {
  checkpoint: any
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  if (!checkpoint) return null
  const v = checkpoint.verification

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full max-w-[400px] sm:max-w-[400px] p-0 overflow-y-auto">
        <SheetHeader className="px-4 pt-4 pb-2">
          <SheetTitle className="flex items-center gap-2 text-base">
            <CheckCircle2 className="h-4 w-4 text-violet-500" />
            {checkpoint.code} · {checkpoint.name}
          </SheetTitle>
          <SheetDescription className="text-xs">Checkpoint verification details</SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-6 space-y-3">
          {/* Status */}
          <div className={cn(
            'flex items-center justify-between rounded-xl p-3',
            v?.status === 'VERIFIED' ? 'bg-violet-500/10' : v?.status === 'FLAGGED' ? 'bg-amber-500/10' : 'bg-rose-500/10'
          )}>
            <span className="text-xs text-muted-foreground">Status</span>
            <span className={cn(
              'text-sm font-bold',
              v?.status === 'VERIFIED' ? 'text-violet-600 dark:text-violet-400' :
              v?.status === 'FLAGGED' ? 'text-amber-600 dark:text-amber-400' :
              'text-rose-600 dark:text-rose-400'
            )}>
              {v?.status ?? 'Not verified'}
            </span>
          </div>

          {/* Verification time */}
          {v?.capturedAt && (
            <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Verification Time</p>
              <p className="mt-0.5 text-sm font-semibold text-foreground">{format(v.capturedAt, 'dd MMM yyyy, HH:mm:ss')}</p>
            </div>
          )}

          {/* Photo evidence */}
          {v?.photoUrl && (
            <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="mb-2 text-[10px] uppercase tracking-wider text-muted-foreground/70">Photo Evidence</p>
              <img src={v.photoUrl} alt={`Checkpoint ${checkpoint.code}`} className="h-40 w-full rounded-lg object-cover" />
            </div>
          )}

          {/* GPS info */}
          {v && (
            <div className="glass rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">GPS & Location</p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <p className="text-muted-foreground/70">Distance to CP</p>
                  <p className="font-semibold text-foreground">{v.distanceToCheckpoint >= 0 ? `${Math.round(v.distanceToCheckpoint)}m` : 'N/A'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground/70">GPS Accuracy</p>
                  <p className="font-semibold text-foreground">±{v.gpsAccuracy?.toFixed(1) ?? '—'}m</p>
                </div>
              </div>
            </div>
          )}

          {/* Timing info */}
          {v && (
            <div className="glass rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Timing</p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <p className="text-muted-foreground/70">Timing Status</p>
                  <p className="font-semibold text-foreground">{v.timingStatus?.replace(/_/g, ' ') ?? '—'}</p>
                </div>
                {v.elapsedTimeSec != null && (
                  <div>
                    <p className="text-muted-foreground/70">Elapsed from previous</p>
                    <p className={cn('font-semibold', v.timeAnomaly ? 'text-rose-600 dark:text-rose-400' : 'text-foreground')}>
                      {v.elapsedTimeSec}s{v.timeAnomaly ? ' ⚠' : ''}
                    </p>
                  </div>
                )}
              </div>
              {v.timeAnomaly && (
                <p className="rounded bg-rose-500/10 px-2 py-1 text-[10px] text-rose-600 dark:text-rose-400">
                  ⚠ Time anomaly flagged for supervisor review
                </p>
              )}
            </div>
          )}

          {/* Notes */}
          {v?.notes && (
            <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Observations</p>
              <p className="mt-1 text-sm text-foreground">{v.notes}</p>
            </div>
          )}

          {/* Arrival confirmation */}
          {v?.arrivalConfirmedAt && (
            <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Arrival Confirmed</p>
              <p className="mt-0.5 text-sm font-semibold text-sky-600 dark:text-sky-400">{format(v.arrivalConfirmedAt, 'HH:mm:ss')}</p>
            </div>
          )}

          {/* Suspicious flags */}
          {v?.suspiciousFlags && (
            <div className="glass rounded-xl border border-rose-500/20 bg-rose-500/5 p-3">
              <p className="text-[10px] uppercase tracking-wider text-rose-600 dark:text-rose-400">Suspicious Flags</p>
              <p className="mt-1 text-sm text-foreground">{JSON.parse(v.suspiciousFlags).join(', ')}</p>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}


// ─── SOS Button ─────────────────────────────────────────────────────────────
function SOSButton({ guard, onSOS }: { guard: Guard; onSOS?: (data: { guardId: string; guardName: string; lat: number; lng: number; accuracy: number; locationLabel?: string; message?: string }) => void }) {
  const qc = useQueryClient()
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [holding, setHolding] = React.useState(false)
  const [holdProgress, setHoldProgress] = React.useState(0)
  const timerRef = React.useRef<any>(null)

  const activate = useMutation({
    mutationFn: async () => {
      const pos = await getPosition()
      // Label the SOS with the nearest database checkpoint (falls back to raw GPS
      // coordinates when no checkpoint has coordinates configured)
      const locationLabel = buildLocationLabel(pos.lat, pos.lng)
      return api.activateSOS({ ...pos, guardId: guard.id, locationLabel, message: `SOS activated by ${guard.name}` })
    },
    onSuccess: (data: any) => {
      toast.error('🚨 EMERGENCY SOS ACTIVATED — Supervisor notified')
      setConfirmOpen(false)
      // Immediately refresh guard data so the EMERGENCY status + banner shows instantly
      qc.invalidateQueries({ queryKey: ['guards'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      // Trigger real-time SOS alert via Socket.IO
      if (onSOS) {
        const alertLat = data?.alert?.lat ?? guard.currentLat ?? 0
        const alertLng = data?.alert?.lng ?? guard.currentLng ?? 0
        onSOS({
          guardId: guard.id,
          guardName: guard.name,
          lat: alertLat,
          lng: alertLng,
          accuracy: data?.alert?.accuracy ?? guard.currentAccuracy ?? 6,
          locationLabel: buildLocationLabel(alertLat, alertLng),
          message: `SOS activated by ${guard.name}`,
        })
      }
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const startHold = () => {
    setHolding(true)
    setHoldProgress(0)
    let p = 0
    timerRef.current = setInterval(() => {
      p += 4
      setHoldProgress(p)
      if (p >= 100) {
        clearInterval(timerRef.current)
        activate.mutate()
        setHolding(false)
        setHoldProgress(0)
      }
    }, 50)
  }
  const cancelHold = () => {
    if (timerRef.current) clearInterval(timerRef.current)
    setHolding(false)
    setHoldProgress(0)
  }

  return (
    <>
      <button
        onMouseDown={startHold}
        onMouseUp={cancelHold}
        onMouseLeave={cancelHold}
        onTouchStart={startHold}
        onTouchEnd={cancelHold}
        className="relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-br from-rose-600 to-red-700 p-4 text-white shadow-lg shadow-rose-500/30 active:scale-[0.98] transition-transform"
      >
        {!holding && (
          <div className="absolute inset-0 animate-pulse bg-rose-500/20" />
        )}
        {holding && (
          <div className="absolute inset-y-0 left-0 bg-rose-900/50" style={{ width: `${holdProgress}%` }} />
        )}
        <Siren className="relative h-6 w-6" />
        <span className="relative text-base font-bold tracking-wide">EMERGENCY SOS</span>
      </button>
      <p className="text-center text-[10px] text-muted-foreground/70">Hold to activate · Supervisor will be alerted</p>

      <Sheet open={confirmOpen} onOpenChange={setConfirmOpen}>
        <SheetContent className="max-w-[400px]">
          <SheetHeader>
            <SheetTitle className="text-rose-600">Confirm Emergency</SheetTitle>
            <SheetDescription>This will alert all supervisors with your live location.</SheetDescription>
          </SheetHeader>
          <SheetFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button className="bg-rose-600 hover:bg-rose-700" onClick={() => activate.mutate()} disabled={activate.isPending}>
              <Siren className="mr-1.5 h-4 w-4" /> Activate SOS
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  )
}

// ─── Haversine distance calculation (meters) ─────────────────────────────────
function calcDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLng = (lng2 - lng1) * Math.PI / 180
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}

// ─── Checkpoint capture sheet (GPS-based verification — no barcode) ──────────
function CheckpointCaptureSheet({ open, onOpenChange, checkpoint, sessionId, onSubmitted, guardName, patrolName, nextCheckpoint, completedCount, totalCount }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  checkpoint: any
  sessionId: string
  onSubmitted: () => void
  guardName?: string
  patrolName?: string
  nextCheckpoint?: any
  completedCount?: number
  totalCount?: number
}) {
  const [step, setStep] = React.useState<'photo' | 'checklist' | 'review' | 'submitting' | 'result'>('photo')
  const [photo, setPhoto] = React.useState<string | null>(null)
  const [answers, setAnswers] = React.useState<Record<number, string>>({})
  const [notes, setNotes] = React.useState('')
  const [result, setResult] = React.useState<any>(null)
  const [gpsStatus, setGpsStatus] = React.useState<'idle' | 'acquiring' | 'acquired' | 'denied' | 'unavailable'>('idle')
  const [gpsLocation, setGpsLocation] = React.useState<{ lat: number; lng: number; accuracy: number } | null>(null)
  const [gpsDistance, setGpsDistance] = React.useState<number | null>(null)

  React.useEffect(() => {
    if (open) {
      setStep('photo')
      setPhoto(null); setAnswers({}); setNotes(''); setResult(null)
      setGpsStatus('idle'); setGpsLocation(null); setGpsDistance(null)
    }
  }, [open, checkpoint])

  // GPS retrieval
  const getGpsLocation = React.useCallback(() => {
    setGpsStatus('acquiring')
    if (!navigator.geolocation) {
      setGpsStatus('unavailable')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords
        setGpsLocation({ lat: latitude, lng: longitude, accuracy })
        const cpLat = checkpoint?.lat ?? 3.139
        const cpLng = checkpoint?.lng ?? 101.6869
        setGpsDistance(calcDistance(latitude, longitude, cpLat, cpLng))
        setGpsStatus('acquired')
      },
      (err) => {
        setGpsStatus(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable')
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    )
  }, [checkpoint])

  // Auto-get GPS when entering photo step
  React.useEffect(() => {
    if (step === 'photo' && gpsStatus === 'idle') {
      getGpsLocation()
    }
  }, [step, gpsStatus, getGpsLocation])

  const submit = useMutation({
    mutationFn: () => api.submitVerification({
      sessionId,
      checkpointId: checkpoint.id,
      photo: photo ?? 'captured',
      lat: gpsLocation?.lat ?? 0,
      lng: gpsLocation?.lng ?? 0,
      gpsAccuracy: gpsLocation?.accuracy ?? 0,
      clientTimestamp: new Date().toISOString(),
      checklist: SAFETY_CHECKLIST.map((c, i) => ({ q: c.q, a: answers[i] ?? '', critical: c.critical })),
      notes: notes || undefined,
      deviceInfo: navigator.userAgent.slice(0, 80),
    }),
    onSuccess: (r) => { setResult(r); setStep('result') },
    onError: (e: Error) => { setResult({ status: 'REJECTED', reason: e.message }); setStep('result') },
  })

  if (!checkpoint) return null

  const allAnswered = SAFETY_CHECKLIST.every((_, i) => answers[i])

  const detectedIssues = SAFETY_CHECKLIST.map((c, i) => ({
    question: c.q, answer: answers[i], category: c.category,
    hasIssue: answers[i] === (c.issueOn === 'YES' ? 'Yes' : 'No'),
  })).filter((c) => c.hasIssue)

  const hasIssues = detectedIssues.length > 0
  const notesRequired = hasIssues && !notes.trim()

  // GPS validation
  const cpRadius = checkpoint?.radiusM ?? 20
  const cpLat = checkpoint?.lat ?? 3.139
  const cpLng = checkpoint?.lng ?? 101.6869
  const gpsValidation: 'within' | 'outside' | 'poor_accuracy' | null = gpsLocation && gpsDistance != null
    ? gpsDistance <= cpRadius
      ? gpsLocation.accuracy <= 50 ? 'within' : 'poor_accuracy'
      : 'outside'
    : null

  const canProceedFromPhoto = photo && gpsLocation && gpsStatus === 'acquired'

  // Step indicator — 3 steps
  const steps = [
    { id: 'photo', label: 'Photo & GPS', num: 1 },
    { id: 'checklist', label: 'Checklist', num: 2 },
    { id: 'review', label: 'Review', num: 3 },
  ] as const
  const currentStepIndex = steps.findIndex((s) => s.id === step)
  const isWorkflowStep = step === 'photo' || step === 'checklist' || step === 'review'

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full max-w-[400px] sm:max-w-[400px] p-0 overflow-y-auto">
        {/* Header */}
        <SheetHeader className="px-4 pt-4 pb-2 border-b border-white/10">
          <SheetTitle className="flex items-center gap-2 text-base">
            {isWorkflowStep && step !== 'photo' && (
              <button onClick={() => {
                if (step === 'checklist') setStep('photo')
                else if (step === 'review') setStep('checklist')
              }} className="text-muted-foreground hover:text-foreground">
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            {step === 'photo' && 'Checkpoint Verification'}
            {step === 'checklist' && 'Safety Checklist'}
            {step === 'review' && 'Review & Submit'}
            {step === 'submitting' && 'Submitting...'}
            {step === 'result' && 'Verification Result'}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {checkpoint.code} · {checkpoint.name}
            {patrolName && <span className="text-muted-foreground/50"> · {patrolName}</span>}
          </SheetDescription>
        </SheetHeader>

        {/* Step progress indicator — 3 steps */}
        {isWorkflowStep && (
          <div className="px-4 py-3 border-b border-white/10">
            <div className="flex items-center justify-between">
              {steps.map((s, idx) => {
                const isCompleted = currentStepIndex > idx
                const isCurrent = currentStepIndex === idx
                return (
                  <React.Fragment key={s.id}>
                    <div className="flex flex-col items-center gap-1">
                      <div className={cn(
                        'flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold transition-all',
                        isCompleted ? 'bg-violet-500 text-white' : isCurrent ? 'bg-violet-500 text-white ring-4 ring-violet-500/20' : 'glass border border-white/10 bg-white/5 text-muted-foreground/50'
                      )}>
                        {isCompleted ? <CheckCircle2 className="h-3.5 w-3.5" /> : s.num}
                      </div>
                      <span className={cn('text-[8px] font-medium', isCompleted || isCurrent ? 'text-violet-500' : 'text-muted-foreground/50')}>{s.label}</span>
                    </div>
                    {idx < steps.length - 1 && (
                      <div className={cn('h-0.5 flex-1 mx-1 rounded-full transition-all', currentStepIndex > idx ? 'bg-violet-500/40' : 'bg-white/10')} />
                    )}
                  </React.Fragment>
                )
              })}
            </div>
            <p className="mt-2 text-center text-[10px] text-muted-foreground/70">Step {currentStepIndex + 1} of {steps.length}</p>
          </div>
        )}

        <div className="px-4 pb-6 pt-3">
          {/* ─── Step 1: Photo & GPS Location ──────────────────── */}
          {step === 'photo' && (
            <div className="space-y-3">
              {/* Camera capture */}
              <CameraCapture checkpointCode={checkpoint.code} onCapture={(p) => { setPhoto(p) }} />

              {/* Location Verification Card */}
              <div className="glass rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Location Verification</p>

                {/* GPS Status */}
                {gpsStatus === 'acquiring' && (
                  <div className="flex items-center gap-2 text-xs text-violet-500">
                    <div className="h-3 w-3 animate-spin rounded-full border-2 border-violet-500/30 border-t-violet-500" />
                    <span>Obtaining your current location...</span>
                  </div>
                )}

                {gpsStatus === 'acquired' && gpsLocation && (
                  <>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <p className="text-muted-foreground/70">Latitude</p>
                        <p className="font-semibold text-foreground">{gpsLocation.lat.toFixed(6)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground/70">Longitude</p>
                                                <p className="font-semibold text-foreground">{gpsLocation.lng.toFixed(6)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground/70">GPS Accuracy</p>
                        <p className="font-semibold text-foreground">±{gpsLocation.accuracy.toFixed(1)}m</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground/70">Distance to CP</p>
                        <p className="font-semibold text-foreground">{gpsDistance}m</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-muted-foreground/70">Allowed Radius: {cpRadius}m</span>
                      <span className={cn(
                        'rounded-full px-2 py-0.5 font-bold',
                        gpsValidation === 'within' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' :
                        gpsValidation === 'outside' ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400' :
                        'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      )}>
                        {gpsValidation === 'within' ? '✓ Within Radius' :
                         gpsValidation === 'outside' ? '⚠ Outside Radius' :
                         '⚠ Poor Accuracy'}
                      </span>
                    </div>
                    {gpsValidation === 'outside' && (
                      <p className="rounded bg-amber-500/10 px-2 py-1 text-[10px] text-amber-600 dark:text-amber-400">
                        Your location is {gpsDistance}m from the checkpoint (allowed: {cpRadius}m). This will be flagged for supervisor review.
                      </p>
                    )}
                    {gpsValidation === 'poor_accuracy' && (
                      <p className="rounded bg-rose-500/10 px-2 py-1 text-[10px] text-rose-600 dark:text-rose-400">
                        GPS accuracy is ±{gpsLocation.accuracy.toFixed(0)}m. Please retry for a more accurate reading.
                      </p>
                    )}
                    <button onClick={getGpsLocation} className="text-[10px] text-violet-500 hover:underline">
                      ↻ Retry GPS
                    </button>
                  </>
                )}

                {gpsStatus === 'denied' && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs text-rose-500">
                      <AlertTriangle className="h-4 w-4" />
                      <span>Location permission denied</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">Location access is required for checkpoint verification. Please enable location in your browser settings.</p>
                    <button onClick={getGpsLocation} className="rounded-lg bg-violet-600 px-3 py-1.5 text-[10px] font-bold text-white">
                      Retry Location
                    </button>
                  </div>
                )}

                {gpsStatus === 'unavailable' && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs text-rose-500">
                      <AlertTriangle className="h-4 w-4" />
                      <span>Location unavailable</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">GPS could not be retrieved. Please ensure location services are enabled.</p>
                    <button onClick={getGpsLocation} className="rounded-lg bg-violet-600 px-3 py-1.5 text-[10px] font-bold text-white">
                      Retry Location
                    </button>
                  </div>
                )}
              </div>

              {/* Info notice */}
              <div className="glass rounded-lg border border-white/10 bg-white/5 p-2.5 text-[11px] text-muted-foreground">
                <p className="flex items-center gap-1.5 font-medium text-foreground">
                  <ShieldCheck className="h-3.5 w-3.5 text-violet-500" /> GPS + Photo Verification
                </p>
                <p className="mt-0.5">Your location coordinates and GPS accuracy are recorded with your photo. The official timestamp is set by the server.</p>
              </div>

              {/* Continue button */}
              <Button
                onClick={() => setStep('checklist')}
                disabled={!canProceedFromPhoto}
                className="w-full bg-violet-600 hover:bg-violet-700"
              >
                {canProceedFromPhoto ? <>Continue to Checklist <ArrowRight className="ml-1.5 h-4 w-4" /></> : !photo ? 'Capture photo to continue' : 'Waiting for GPS...'}
              </Button>
            </div>
          )}

          {/* ─── Step 2: Safety Checklist ──────────────────────── */}
          {step === 'checklist' && (
            <div className="space-y-3">
              {/* Photo + GPS summary */}
              {photo && (
                <div className="glass rounded-lg border border-white/10 bg-white/5 p-2">
                  <div className="flex items-center gap-2">
                    <img src={photo} alt="Checkpoint evidence" className="h-16 w-16 rounded-md object-cover" />
                    {gpsLocation && (
                      <div className="text-[10px] text-muted-foreground">
                        <p>📍 {gpsLocation.lat.toFixed(4)}, {gpsLocation.lng.toFixed(4)}</p>
                        <p>±{gpsLocation.accuracy.toFixed(0)}m · {gpsDistance}m from CP</p>
                        <p className={cn('font-semibold', gpsValidation === 'within' ? 'text-emerald-500' : 'text-amber-500')}>
                          {gpsValidation === 'within' ? '✓ Within radius' : '⚠ Outside radius'}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Completion progress */}
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground">Checklist Progress</span>
                <span className="font-semibold text-foreground">
                  {Object.keys(answers).filter((k) => answers[Number(k)]).length} / {SAFETY_CHECKLIST.length} answered
                </span>
              </div>

              {/* Checklist questions */}
              <div className="space-y-2">
                {SAFETY_CHECKLIST.map((c, i) => {
                  const answer = answers[i]
                  const hasIssue = answer === (c.issueOn === 'YES' ? 'Yes' : 'No')
                  return (
                    <div key={i} className={cn(
                      'glass rounded-lg border p-2.5 transition-all',
                      hasIssue ? 'border-amber-500/40 bg-amber-500/5' : 'border-white/10 bg-white/5'
                    )}>
                      <p className="text-xs font-medium text-foreground">{c.q} {c.critical && <span className="text-rose-500">*</span>}</p>
                      <div className="mt-2 flex gap-1.5">
                        {['Yes', 'No', 'N/A'].map((opt) => {
                          const isSelected = answer === opt
                          const isIssueOpt = opt === (c.issueOn === 'YES' ? 'Yes' : 'No')
                          return (
                            <button key={opt} onClick={() => setAnswers({ ...answers, [i]: opt })}
                              className={cn('flex-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-all active:scale-95',
                                isSelected ? (isIssueOpt ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300') : 'border-white/10 text-muted-foreground hover:border-white/20')}>
                              {opt}
                            </button>
                          )
                        })}
                      </div>
                      {hasIssue && (
                        <div className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-500/10 px-2 py-1.5">
                          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" />
                          <p className="text-[10px] text-amber-700 dark:text-amber-300"><strong>Issue Detected:</strong> {c.category} reported at this checkpoint.</p>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Notes */}
              <div>
                <Label className="text-xs">Observations / Notes {hasIssues && <span className="ml-1 text-amber-600">*required when issues are reported</span>}</Label>
                <Textarea placeholder={hasIssues ? 'Describe the issues you observed...' : 'Add observations (optional)'} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="glass mt-1 text-xs" />
              </div>

              <Button onClick={() => setStep('review')} disabled={!allAnswered || notesRequired} className="w-full bg-violet-600 hover:bg-violet-700">
                {allAnswered ? (notesRequired ? 'Notes required for issues' : <>Review & Submit <ArrowRight className="ml-1.5 h-4 w-4" /></>) : 'Answer all questions to continue'}
              </Button>
            </div>
          )}

          {/* ─── Step 3: Review & Submit ───────────────────────── */}
          {step === 'review' && (
            <div className="space-y-3">
              {/* Checkpoint info */}
              <div className="glass rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Checkpoint</span>
                  <span className="text-xs font-semibold text-foreground">{checkpoint.code} · {checkpoint.name}</span>
                </div>
                {patrolName && (
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Patrol</span>
                    <span className="text-xs font-semibold text-foreground">{patrolName}</span>
                  </div>
                )}
                {guardName && (
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Guard</span>
                    <span className="text-xs font-semibold text-foreground">{guardName}</span>
                  </div>
                )}
              </div>

              {/* GPS Location info */}
              {gpsLocation && (
                <div className="glass rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">GPS Location</p>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <p className="text-muted-foreground/70">Latitude</p>
                      <p className="font-semibold text-foreground">{gpsLocation.lat.toFixed(6)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground/70">Longitude</p>
                      <p className="font-semibold text-foreground">{gpsLocation.lng.toFixed(6)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground/70">Accuracy</p>
                      <p className="font-semibold text-foreground">±{gpsLocation.accuracy.toFixed(1)}m</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground/70">Distance</p>
                      <p className="font-semibold text-foreground">{gpsDistance}m (radius: {cpRadius}m)</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-muted-foreground/70">Location Status</span>
                    <span className={cn(
                      'rounded-full px-2 py-0.5 text-[9px] font-bold',
                      gpsValidation === 'within' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' :
                      gpsValidation === 'outside' ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400' :
                      'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                    )}>
                      {gpsValidation === 'within' ? 'Within Radius' : gpsValidation === 'outside' ? 'Outside Radius' : 'Poor Accuracy'}
                    </span>
                  </div>
                </div>
              )}

              {/* Photo preview */}
              <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
                <p className="mb-2 text-[10px] uppercase tracking-wider text-muted-foreground/70">Photo Evidence</p>
                {photo && <img src={photo} alt="Checkpoint evidence" className="h-28 w-full rounded-md object-cover" />}
                <p className="mt-1.5 flex items-center gap-1 text-[10px] text-violet-600 dark:text-violet-400">
                  <CheckCircle2 className="h-3 w-3" /> Captured
                </p>
              </div>

              {/* Checklist responses */}
              <div className="glass rounded-xl border border-white/10 bg-white/5 p-3 space-y-1.5">
                <p className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground/70">Checklist Responses</p>
                {SAFETY_CHECKLIST.map((c, i) => {
                  const answer = answers[i] ?? '—'
                  const hasIssue = answer === (c.issueOn === 'YES' ? 'Yes' : 'No')
                  return (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground truncate pr-2">{c.q}</span>
                      <span className={cn('shrink-0 font-semibold', hasIssue ? 'text-amber-600 dark:text-amber-400' : answer === 'Yes' || answer === 'No' ? 'text-foreground' : 'text-muted-foreground')}>
                        {answer}{hasIssues && hasIssue && ' ⚠'}
                      </span>
                    </div>
                  )
                })}
              </div>

              {/* Issues summary */}
              {hasIssues && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" /> {detectedIssues.length} Issue{detectedIssues.length > 1 ? 's' : ''} Reported
                  </p>
                  <div className="mt-1.5 space-y-0.5">
                    {detectedIssues.map((issue, i) => (
                      <p key={i} className="text-[10px] text-amber-700 dark:text-amber-300">• {issue.category}</p>
                    ))}
                  </div>
                  {notes && <p className="mt-1.5 border-t border-amber-500/20 pt-1.5 text-[10px] text-foreground">📝 {notes}</p>}
                </div>
              )}

              {!hasIssues && notes && (
                <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Observations</p>
                  <p className="mt-1 text-xs text-foreground">{notes}</p>
                </div>
              )}

              {/* Action buttons */}
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setStep('checklist')} className="flex-1">
                  <ChevronLeft className="mr-1 h-4 w-4" /> Back
                </Button>
                <Button onClick={() => { setStep('submitting'); submit.mutate() }} disabled={submit.isPending} className="flex-1 bg-violet-600 hover:bg-violet-700">
                  <ShieldCheck className="mr-1.5 h-4 w-4" /> Submit Verification
                </Button>
              </div>
            </div>
          )}

          {/* ─── Submitting ──────────────────────────────────────── */}
          {step === 'submitting' && (
            <div className="flex flex-col items-center justify-center gap-3 py-12">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-violet-500" />
              <p className="text-sm font-medium text-foreground">Submitting verification...</p>
              <p className="text-[11px] text-muted-foreground">Validating photo, GPS & timestamp</p>
            </div>
          )}

          {/* ─── Result ──────────────────────────────────────────── */}
          {step === 'result' && result && (
            <div className="space-y-3">
              {/* Success/failure banner */}
              <div className={cn(
                'rounded-xl p-4 text-center',
                result.status === 'VERIFIED' ? 'bg-violet-500/10' : result.status === 'FLAGGED' ? 'bg-amber-500/10' : 'bg-rose-500/10'
              )}>
                {result.status === 'VERIFIED' ? (
                  <CheckCircle2 className="mx-auto h-12 w-12 text-violet-500" />
                ) : result.status === 'FLAGGED' ? (
                  <ShieldCheck className="mx-auto h-12 w-12 text-amber-500" />
                ) : (
                  <AlertTriangle className="mx-auto h-12 w-12 text-rose-500" />
                )}
                <p className={cn('mt-2 text-lg font-bold', result.status === 'VERIFIED' ? 'text-violet-700 dark:text-violet-300' : result.status === 'FLAGGED' ? 'text-amber-700 dark:text-amber-300' : 'text-rose-700 dark:text-rose-300')}>
                  {result.status === 'VERIFIED' ? 'Checkpoint Verified' : result.status === 'FLAGGED' ? 'Verified — Flagged for Review' : 'Verification Failed'}
                </p>
                {result.reason && <p className="mt-1 text-xs text-foreground">{result.reason}</p>}
              </div>

              {/* Verification details */}
              <div className="glass rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Verification Details</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <p className="text-muted-foreground/70">Checkpoint</p>
                    <p className="font-semibold text-foreground">{checkpoint.code}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground/70">Photo Evidence</p>
                    <p className="font-semibold text-violet-600 dark:text-violet-400 flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3" /> Submitted
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground/70">GPS Location</p>
                    <p className={cn('font-semibold flex items-center gap-1',
                      gpsValidation === 'within' ? 'text-emerald-600 dark:text-emerald-400' :
                      gpsValidation === 'outside' ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400')}>
                      {gpsValidation === 'within' ? '✓ Within Radius' : gpsValidation === 'outside' ? '⚠ Outside' : '⚠ Poor'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground/70">Distance</p>
                    <p className="font-semibold text-foreground">{gpsDistance}m / {cpRadius}m</p>
                  </div>
                </div>
              </div>

              {/* GPS coordinates */}
              {gpsLocation && (
                <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
                  <p className="mb-1.5 text-[10px] uppercase tracking-wider text-muted-foreground/70">GPS Coordinates</p>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div><p className="text-muted-foreground/70">Lat</p><p className="font-semibold text-foreground">{gpsLocation.lat.toFixed(4)}</p></div>
                    <div><p className="text-muted-foreground/70">Lng</p><p className="font-semibold text-foreground">{gpsLocation.lng.toFixed(4)}</p></div>
                    <div><p className="text-muted-foreground/70">Accuracy</p><p className="font-semibold text-foreground">±{gpsLocation.accuracy.toFixed(0)}m</p></div>
                  </div>
                </div>
              )}

              {/* Timing assessment */}
              {result.timingStatus && (
                <div className="glass rounded-xl border border-white/10 bg-white/5 p-3 space-y-1.5">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Timing Assessment</p>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Schedule Status</span>
                    <span className={cn('font-semibold', result.timingStatus?.includes('LATE') ? 'text-amber-600 dark:text-amber-400' : 'text-violet-600 dark:text-violet-400')}>
                      {result.timingStatus?.replace(/_/g, ' ')}
                    </span>
                  </div>
                  {result.flags?.length > 0 && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Flags</span>
                      <span className="font-semibold text-amber-600 dark:text-amber-400">{result.flags.join(', ')}</span>
                    </div>
                  )}
                  {(result.flags?.length > 0 || result.status === 'FLAGGED') && (
                    <p className="rounded bg-amber-500/10 px-2 py-1 text-[10px] text-amber-600 dark:text-amber-400">
                      Unusual checkpoint interval detected. Flagged for supervisor review.
                    </p>
                  )}
                </div>
              )}

              {/* Patrol progress */}
              {totalCount != null && (
                <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Patrol Progress</span>
                    <span className="font-bold text-foreground">{(completedCount ?? 0) + 1} / {totalCount} checkpoints</span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-violet-400 transition-all duration-500"
                      style={{ width: `${Math.round(((completedCount ?? 0) + 1) / totalCount * 100)}%` }} />
                  </div>
                </div>
              )}

              {/* Next checkpoint */}
              {nextCheckpoint && result.status === 'VERIFIED' && (
                <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Next Checkpoint</p>
                  <p className="mt-1 text-sm font-bold text-foreground">{nextCheckpoint.code} · {nextCheckpoint.name}</p>
                  <p className="mt-0.5 text-[10px] text-violet-600 dark:text-violet-400">Status: Ready</p>
                </div>
              )}

              {/* Continue button */}
              <Button onClick={onSubmitted} className="w-full bg-violet-600 hover:bg-violet-700">
                <Navigation className="mr-1.5 h-4 w-4" /> Continue Patrol
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

// ─── Incident sheet ─────────────────────────────────────────────────────────
const INCIDENT_TYPES: IncidentType[] = ['THEFT', 'SUSPICIOUS', 'DAMAGE', 'FIRE', 'ACCIDENT', 'ACCESS', 'EQUIPMENT', 'HAZARD', 'OTHER']

// Incident type config — icons + labels
const INCIDENT_CONFIG: Record<string, { icon: React.ComponentType<{ className?: string }>; label: string }> = {
  THEFT: { icon: PackageX, label: 'Theft' },
  SUSPICIOUS: { icon: Eye, label: 'Suspicious' },
  DAMAGE: { icon: AlertTriangle, label: 'Damage' },
  FIRE: { icon: Flame, label: 'Fire' },
  ACCIDENT: { icon: CarFront, label: 'Accident' },
  ACCESS: { icon: UserX, label: 'Access' },
  EQUIPMENT: { icon: Wrench, label: 'Equipment' },
  HAZARD: { icon: AlertTriangle, label: 'Hazard' },
  OTHER: { icon: MoreHorizontal, label: 'Other' },
}

// Severity config — colors + descriptions
const SEVERITY_CONFIG: Record<string, { label: string; color: string; bg: string; border: string; desc: string }> = {
  LOW: { label: 'Low', color: 'text-sky-600 dark:text-sky-400', bg: 'bg-sky-500/10', border: 'border-sky-500', desc: 'Minor issue that does not require immediate intervention.' },
  MEDIUM: { label: 'Medium', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500', desc: 'Requires attention or follow-up.' },
  HIGH: { label: 'High', color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-500/10', border: 'border-orange-500', desc: 'Serious incident requiring prompt action.' },
  CRITICAL: { label: 'Critical', color: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500/10', border: 'border-rose-500', desc: 'Immediate danger or emergency requiring urgent response.' },
}

// Immediate actions
const IMMEDIATE_ACTIONS = [
  'Secured the area',
  'Notified supervisor',
  'Contacted emergency services',
  'Assisted affected person',
  'Monitored the situation',
  'No action taken',
  'Other',
]

function IncidentSheet({ open, onOpenChange, guardId, sessionId, guardName, patrolName }: {
  open: boolean; onOpenChange: (o: boolean) => void; guardId: string; sessionId: string | null; guardName?: string; patrolName?: string
}) {
  const [view, setView] = React.useState<'form' | 'submitting' | 'confirmation'>('form')
  const [type, setType] = React.useState<IncidentType>('SUSPICIOUS')
  const [description, setDescription] = React.useState('')
  const [severity, setSeverity] = React.useState('MEDIUM')
  const [photos, setPhotos] = React.useState<string[]>([])
  const [actions, setActions] = React.useState<string[]>([])
  const [otherAction, setOtherAction] = React.useState('')
  const [result, setResult] = React.useState<any>(null)
  const [reportTime, setReportTime] = React.useState<string>('')
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  // Reset form when sheet opens, load draft if exists
  React.useEffect(() => {
    if (open) {
      setView('form')
      setReportTime(new Date().toLocaleString())
      // Try to load draft
      const draft = localStorage.getItem(`incident_draft_${guardId}`)
      if (draft) {
        try {
          const d = JSON.parse(draft)
          setType(d.type ?? 'SUSPICIOUS')
          setDescription(d.description ?? '')
          setSeverity(d.severity ?? 'MEDIUM')
          setPhotos(d.photos ?? [])
          setActions(d.actions ?? [])
          setOtherAction(d.otherAction ?? '')
        } catch {}
      }
    }
  }, [open, guardId])

  // Photo handling
  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files) return
    Array.from(files).forEach((file) => {
      const reader = new FileReader()
      reader.onload = () => {
        setPhotos((prev) => [...prev, reader.result as string])
      }
      reader.readAsDataURL(file)
    })
    e.target.value = ''
  }

  const removePhoto = (idx: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== idx))
  }

  // Action toggle
  const toggleAction = (action: string) => {
    setActions((prev) => {
      if (action === 'No action taken') {
        // If selecting "No action taken", clear others
        return prev.includes(action) ? [] : [action]
      }
      // Remove "No action taken" if selecting something else
      const without = prev.filter((a) => a !== 'No action taken')
      return without.includes(action) ? without.filter((a) => a !== action) : [...without, action]
    })
  }

  // Save draft
  const saveDraft = () => {
    const draft = { type, description, severity, photos, actions, otherAction }
    localStorage.setItem(`incident_draft_${guardId}`, JSON.stringify(draft))
    toast.success('Draft saved')
  }

  // Submit
  const submit = useMutation({
    mutationFn: async () => {
      const pos = await getPosition().catch(() => ({ lat: 3.139, lng: 101.6869, accuracy: 6 }))
      const res = await fetch('/api/incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guardId, sessionId, type, description, severity,
          lat: pos.lat, lng: pos.lng, locationLabel: patrolName ?? 'Patrol area',
          photoUrls: photos,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || 'Failed to submit')
      return data
    },
    onSuccess: (data) => {
      setResult(data)
      setView('confirmation')
      // Clear draft
      localStorage.removeItem(`incident_draft_${guardId}`)
      // Reset form
      setDescription('')
      setPhotos([])
      setActions([])
      setOtherAction('')
      toast.success('Incident report submitted')
    },
    onError: (e: Error) => {
      setView('form')
      toast.error(e.message || 'Failed to submit')
    },
  })

  const handleSubmit = () => {
    if (description.trim().length < 10) {
      toast.error('Please provide a description (at least 10 characters)')
      return
    }
    setView('submitting')
    submit.mutate()
  }

  const handleClose = () => {
    if (view === 'form' && (description || photos.length > 0)) {
      if (!confirm('You have unsaved changes. Save as draft?')) {
        localStorage.removeItem(`incident_draft_${guardId}`)
      } else {
        saveDraft()
      }
    }
    onOpenChange(false)
  }

  const sev = SEVERITY_CONFIG[severity]
  const isCritical = severity === 'CRITICAL'
  const canSubmit = description.trim().length >= 10 && !submit.isPending

  return (
    <Sheet open={open} onOpenChange={(o) => !o && handleClose()}>
      <SheetContent className="w-full max-w-[400px] sm:max-w-[400px] p-0 overflow-y-auto">
        {/* Header */}
        <SheetHeader className="px-4 pt-4 pb-2 border-b border-white/10">
          <SheetTitle className="flex items-center gap-2 text-base">
            {view === 'form' && (
              <button onClick={handleClose} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            )}
            {view === 'confirmation' && (
              <button onClick={() => onOpenChange(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            )}
            {view === 'form' && <><AlertTriangle className="h-5 w-5 text-amber-500" /> Report Incident</>}
            {view === 'submitting' && 'Submitting...'}
            {view === 'confirmation' && 'Incident Submitted'}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {view === 'form' && 'Record an incident encountered during your patrol.'}
            {view === 'submitting' && 'Submitting your incident report...'}
            {view === 'confirmation' && 'Your incident report has been submitted successfully.'}
          </SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-6 pt-3">
          {/* ─── Form View ───────────────────────────────────── */}
          {view === 'form' && (
            <div className="space-y-4">
              {/* Section A: Incident Type */}
              <div>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Incident Type</p>
                <div className="grid grid-cols-3 gap-2">
                  {INCIDENT_TYPES.map((t) => {
                    const cfg = INCIDENT_CONFIG[t]
                    const Icon = cfg.icon
                    const isSelected = type === t
                    return (
                      <button
                        key={t}
                        onClick={() => setType(t)}
                        className={cn(
                          'flex flex-col items-center gap-1.5 rounded-xl border p-2.5 transition-all active:scale-95',
                          isSelected
                            ? 'border-violet-500 bg-violet-500/10 ring-1 ring-violet-500/30'
                            : 'border-white/10 bg-white/5 hover:border-white/20'
                        )}
                      >
                        <div className={cn(
                          'flex h-8 w-8 items-center justify-center rounded-lg transition-colors',
                          isSelected ? 'bg-violet-500/20 text-violet-500' : 'bg-white/5 text-muted-foreground/70'
                        )}>
                          <Icon className="h-4 w-4" />
                        </div>
                        <span className={cn('text-[10px] font-medium', isSelected ? 'text-violet-600 dark:text-violet-400' : 'text-muted-foreground')}>
                          {cfg.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Section B: Severity */}
              <div>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Severity</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {Object.entries(SEVERITY_CONFIG).map(([key, cfg]) => {
                    const isSelected = severity === key
                    return (
                      <button
                        key={key}
                        onClick={() => setSeverity(key)}
                        className={cn(
                          'rounded-lg border px-2 py-2 text-[10px] font-bold transition-all active:scale-95',
                          isSelected
                            ? cn(cfg.border, cfg.bg, cfg.color, 'ring-1')
                            : 'border-white/10 bg-white/5 text-muted-foreground/70'
                        )}
                      >
                        {cfg.label}
                      </button>
                    )
                  })}
                </div>
                {/* Severity description */}
                <p className={cn('mt-2 rounded-lg px-2.5 py-1.5 text-[10px]', sev.bg, sev.color)}>
                  {sev.desc}
                </p>
                {/* Critical warning */}
                {isCritical && (
                  <div className="mt-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 animate-pulse">
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                      <div>
                        <p className="text-xs font-bold text-rose-600 dark:text-rose-400">Critical Incident Warning</p>
                        <p className="mt-0.5 text-[10px] text-rose-600 dark:text-rose-400/80">
                          This incident requires urgent attention. Your supervisor will be prioritized for notification.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Section C: Description */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Description</p>
                  <span className={cn('text-[9px]', description.length < 10 ? 'text-amber-600' : 'text-muted-foreground/50')}>
                    {description.length} / 10 min
                  </span>
                </div>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  placeholder="Describe what happened, what you observed, and any relevant details..."
                  className="glass text-xs"
                />
                {description.length > 0 && description.length < 10 && (
                  <p className="mt-1 text-[10px] text-amber-600">Description must be at least 10 characters</p>
                )}
              </div>

              {/* Section D: Incident Context */}
              <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Incident Context</p>
                <div className="space-y-1.5 text-xs">
                  {guardName && (
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground/70">Guard</span>
                      <span className="font-semibold text-foreground">{guardName}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground/70">Patrol</span>
                    <span className="font-semibold text-foreground">{patrolName ?? 'No active patrol'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground/70">Reported At</span>
                    <span className="font-semibold text-foreground">{reportTime}</span>
                  </div>
                </div>
              </div>

              {/* Section E: Evidence */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Evidence (Optional)</p>
                  <span className="text-[9px] text-muted-foreground/50">{photos.length} photo{photos.length !== 1 ? 's' : ''}</span>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  multiple
                  onChange={handlePhotoSelect}
                  className="hidden"
                />
                <div className="flex flex-wrap gap-2">
                  {/* Take photo button */}
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-white/15 bg-white/5 text-muted-foreground/70 transition-all hover:border-violet-500/40 hover:text-violet-500 active:scale-95"
                  >
                    <CameraIcon className="h-5 w-5" />
                    <span className="text-[8px] font-medium">Take Photo</span>
                  </button>
                  {/* Photo previews */}
                  {photos.map((photo, idx) => (
                    <div key={idx} className="group relative h-20 w-20 overflow-hidden rounded-xl border border-white/10">
                      <img src={photo} alt={`Evidence ${idx + 1}`} className="h-full w-full object-cover" />
                      <button
                        onClick={() => removePhoto(idx)}
                        className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-bl-lg rounded-tr-xl bg-rose-500/80 text-white transition-opacity"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 text-[10px] text-muted-foreground/50">
                  Do not put yourself at risk to collect evidence.
                </p>
              </div>

              {/* Section F: Immediate Actions */}
              <div>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Immediate Actions Taken</p>
                <div className="space-y-1.5">
                  {IMMEDIATE_ACTIONS.map((action) => {
                    const isSelected = actions.includes(action)
                    const isOther = action === 'Other'
                    return (
                      <div key={action}>
                        <button
                          onClick={() => toggleAction(action)}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-all',
                            isSelected
                              ? 'border-violet-500 bg-violet-500/10'
                              : 'border-white/10 bg-white/5 hover:border-white/20'
                          )}
                        >
                          <div className={cn(
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-all',
                            isSelected ? 'border-violet-500 bg-violet-500' : 'border-white/20'
                          )}>
                            {isSelected && <CheckCircle2 className="h-3 w-3 text-white" />}
                          </div>
                          <span className={cn('text-xs', isSelected ? 'text-foreground font-medium' : 'text-muted-foreground')}>
                            {action}
                          </span>
                        </button>
                        {/* Other text field */}
                        {isOther && isSelected && (
                          <Input
                            value={otherAction}
                            onChange={(e) => setOtherAction(e.target.value)}
                            placeholder="Describe the action taken..."
                            className="glass mt-1.5 text-xs"
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Submit + Save Draft */}
              <div className="space-y-2 pt-1">
                <Button
                  onClick={handleSubmit}
                  disabled={!canSubmit}
                  className={cn('w-full', isCritical ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700')}
                >
                  <Send className="mr-1.5 h-4 w-4" /> Submit Incident Report
                </Button>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={saveDraft} className="flex-1 text-xs">
                    Save Draft
                  </Button>
                  <Button variant="ghost" onClick={handleClose} className="flex-1 text-xs">
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* ─── Submitting View ─────────────────────────────── */}
          {view === 'submitting' && (
            <div className="flex flex-col items-center justify-center gap-3 py-12">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-amber-500" />
              <p className="text-sm font-medium text-foreground">Submitting incident report...</p>
              <p className="text-[11px] text-muted-foreground">Recording incident details and notifying supervisor</p>
            </div>
          )}

          {/* ─── Confirmation View ───────────────────────────── */}
          {view === 'confirmation' && result && (
            <div className="space-y-3">
              {/* Success banner */}
              <div className="rounded-xl bg-violet-500/10 p-4 text-center">
                <CheckCircle2 className="mx-auto h-12 w-12 text-violet-500" />
                <p className="mt-2 text-lg font-bold text-violet-700 dark:text-violet-300">Incident Report Submitted</p>
                <p className="mt-1 text-xs text-muted-foreground">Your incident has been recorded and submitted for review.</p>
              </div>

              {/* Incident details */}
              <div className="glass rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Incident Details</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <p className="text-muted-foreground/70">Incident ID</p>
                    <p className="font-semibold text-foreground">{result.incident?.id?.slice(0, 8) ?? '—'}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground/70">Category</p>
                    <p className="font-semibold text-foreground">{INCIDENT_CONFIG[type]?.label ?? type}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground/70">Severity</p>
                    <p className={cn('font-semibold', sev.color)}>{sev.label}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground/70">Status</p>
                    <p className="font-semibold text-violet-600 dark:text-violet-400">Submitted</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground/70">Patrol</p>
                    <p className="font-semibold text-foreground">{patrolName ?? 'No active patrol'}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground/70">Reported At</p>
                    <p className="font-semibold text-foreground">{reportTime}</p>
                  </div>
                </div>
              </div>

              {/* Supervisor notification */}
              <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Supervisor Notification</span>
                  <span className="flex items-center gap-1 text-xs font-semibold text-violet-600 dark:text-violet-400">
                    <CheckCircle2 className="h-3 w-3" /> Sent
                  </span>
                </div>
              </div>

              {/* Evidence summary */}
              {photos.length > 0 && (
                <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
                  <p className="mb-2 text-[10px] uppercase tracking-wider text-muted-foreground/70">Evidence Attached</p>
                  <div className="flex gap-2">
                    {photos.slice(0, 4).map((photo, idx) => (
                      <div key={idx} className="h-16 w-16 overflow-hidden rounded-lg border border-white/10">
                        <img src={photo} alt={`Evidence ${idx + 1}`} className="h-full w-full object-cover" />
                      </div>
                    ))}
                    {photos.length > 4 && (
                      <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-[10px] text-muted-foreground">
                        +{photos.length - 4}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Actions */}
              <Button onClick={() => onOpenChange(false)} className="w-full bg-violet-600 hover:bg-violet-700">
                <Navigation className="mr-1.5 h-4 w-4" /> Return to Patrol
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

// ─── Start patrol sheet ──────────────────────────────────────────────────────
function StartPatrolSheet({ open, onOpenChange, guardId, onStarted }: { open: boolean; onOpenChange: (o: boolean) => void; guardId: string; onStarted: () => void }) {
  const { data: routesData } = useQuery({ queryKey: ['routes'], queryFn: api.routes })
  const routes = routesData?.routes ?? []
  const [routeId, setRouteId] = React.useState('')

  const start = useMutation({
    mutationFn: () => api.startPatrol({ routeId, guardId }),
    onSuccess: () => { toast.success('Patrol started'); onStarted(); onOpenChange(false) },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full max-w-[400px] sm:max-w-[400px]">
        <SheetHeader>
          <SheetTitle>Start New Patrol</SheetTitle>
          <SheetDescription>Select a patrol route to begin.</SheetDescription>
        </SheetHeader>
        <div className="space-y-2 px-4 pb-6">
          {routes.map((r) => (
            <button key={r.id} onClick={() => setRouteId(r.id)} className={cn('w-full rounded-xl border p-3 text-left', routeId === r.id ? 'border-violet-500 bg-violet-500/10' : 'border-slate-200 dark:border-slate-700')}>
              <p className="text-sm font-medium text-foreground">{r.name}</p>
              <p className="text-[11px] text-muted-foreground/70">{r.checkpointCount} checkpoints · ~{r.estimatedDurationMin} min</p>
            </button>
          ))}
          <Button onClick={() => start.mutate()} disabled={!routeId || start.isPending} className="mt-2 w-full bg-violet-600 hover:bg-violet-700">
            {start.isPending ? 'Starting...' : 'Start Patrol'}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}

// ─── History / Notifications / Profile ───────────────────────────────────────

// History tab with a Patrol / Attendance toggle — the guard can review both
// their patrol sessions and their own attendance history from one place.
function GuardHistoryTabs({ guardId, sessions, simulated }: { guardId: string; sessions: PatrolSession[]; simulated: boolean }) {
  const [mode, setMode] = React.useState<'patrol' | 'attendance'>('patrol')
  return (
    <div className="space-y-3">
      <div className="glass flex rounded-xl border border-white/10 bg-white/5 p-1">
        <button
          onClick={() => setMode('patrol')}
          className={cn('flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all',
            mode === 'patrol' ? 'bg-violet-500/20 text-violet-600 dark:text-violet-300' : 'text-muted-foreground hover:text-foreground')}
        >
          Patrol History
        </button>
        <button
          onClick={() => setMode('attendance')}
          className={cn('flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all',
            mode === 'attendance' ? 'bg-violet-500/20 text-violet-600 dark:text-violet-300' : 'text-muted-foreground hover:text-foreground')}
        >
          Attendance
        </button>
      </div>
      {mode === 'patrol'
        ? <GuardHistory sessions={sessions} />
        : <GuardAttendanceHistory guardId={guardId} simulated={simulated} />}
    </div>
  )
}

function GuardHistory({ sessions }: { sessions: PatrolSession[] }) {
  const [selectedId, setSelectedId] = React.useState<string | null>(null)

  if (sessions.length === 0) return <p className="py-12 text-center text-sm text-muted-foreground/70">No patrol history yet.</p>

  // Show detailed report if a patrol is selected
  if (selectedId) {
    const session = sessions.find((s) => s.id === selectedId)
    if (session) {
      return <GuardPatrolReport session={session} onBack={() => setSelectedId(null)} />
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">Patrol History</p>
      {sessions.map((s) => (
        <button
          key={s.id}
          onClick={() => setSelectedId(s.id)}
          className="glass group w-full rounded-xl border border-white/10 bg-white/5 p-3 text-left transition-all hover:border-violet-500/40 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-foreground">{s.routeName}</p>
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="text-[10px]">{s.status.replace(/_/g, ' ')}</Badge>
              <svg className="h-3 w-3 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground/70">{format(s.startedAt, 'dd MMM, HH:mm')}{s.durationMin && ` · ${s.durationMin} min`}</p>
          <div className="mt-1.5 flex items-center gap-3 text-[11px]">
            <span className="text-violet-600">{s.completedCount} ✓</span>
            {s.missedCount > 0 && <span className="text-rose-600">{s.missedCount} ✗</span>}
            {s.lateCount > 0 && <span className="text-amber-600">{s.lateCount} late</span>}
          </div>
        </button>
      ))}
    </div>
  )
}

// ─── Guard Patrol Report (detailed view) ─────────────────────────────────────
function GuardPatrolReport({ session, onBack }: { session: PatrolSession; onBack: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ['patrol', session.id],
    queryFn: () => api.patrol(session.id),
  })
  const detail = data?.session

  return (
    <div className="space-y-4">
      {/* Back button */}
      <button onClick={onBack} className="flex items-center gap-1.5 text-xs font-medium text-violet-600 dark:text-violet-400">
        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
        Back to History
      </button>

      {/* Report header */}
      <div className="glass rounded-2xl border border-white/10 bg-white/5 p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-foreground">{session.routeName}</p>
            <p className="text-[11px] text-muted-foreground/70">{format(session.startedAt, 'dd MMM yyyy, HH:mm')}{session.endedAt && ` → ${format(session.endedAt, 'HH:mm')}`}</p>
          </div>
          <Badge variant="outline" className={cn('text-[10px]', session.status === 'COMPLETED' ? 'border-violet-500/30 text-violet-600' : session.status === 'COMPLETED_WITH_ISSUES' ? 'border-amber-500/30 text-amber-600' : 'border-rose-500/30 text-rose-600')}>
            {session.status.replace(/_/g, ' ')}
          </Badge>
        </div>
        {session.durationMin && <p className="mt-2 text-[11px] text-muted-foreground">Duration: {session.durationMin} minutes</p>}
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-2.5 text-center">
          <p className="text-lg font-bold text-violet-600">{session.completedCount}</p>
          <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Completed</p>
        </div>
        {session.lateCount > 0 && (
          <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-2.5 text-center">
            <p className="text-lg font-bold text-amber-600">{session.lateCount}</p>
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Late</p>
          </div>
        )}
        {session.missedCount > 0 && (
          <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-2.5 text-center">
            <p className="text-lg font-bold text-rose-600">{session.missedCount}</p>
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Missed</p>
          </div>
        )}
        {session.suspiciousFlags > 0 && (
          <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-2.5 text-center">
            <p className="text-lg font-bold text-rose-600">{session.suspiciousFlags}</p>
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Flagged</p>
          </div>
        )}
      </div>

      {/* Report summary text */}
      {session.report && (
        <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-violet-600">Patrol Report</p>
          <p className="mt-1 text-xs leading-relaxed text-foreground">{session.report}</p>
        </div>
      )}

      {/* Checkpoint details */}
      {isLoading ? (
        <div className="flex items-center justify-center py-8">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-violet-500" />
        </div>
      ) : detail?.checkpoints ? (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">Checkpoint Verifications</p>
          <div className="space-y-2">
            {detail.checkpoints.map((c: any) => {
              const v = c.verification
              const isDone = v && (v.status === 'VERIFIED' || v.status === 'FLAGGED')
              const isMissed = v && v.status === 'MISSED'
              return (
                <div key={c.id} className={cn(
                  'rounded-xl border p-3',
                  isDone ? 'border-violet-500/20 bg-violet-500/5' : isMissed ? 'border-rose-500/20 bg-rose-500/5' : 'glass border-white/10 bg-white/5'
                )}>
                  <div className="flex items-center gap-2">
                    <span className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                      isDone ? 'bg-violet-500 text-white' : isMissed ? 'bg-rose-500 text-white' : 'bg-slate-200 text-muted-foreground dark:bg-slate-700'
                    )}>
                      {isDone ? <CheckCircle2 className="h-4 w-4" /> : c.sequence}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-foreground">{c.code} · {c.name}</p>
                      {v ? (
                        <p className="text-[10px] text-muted-foreground/70">
                          {v.capturedAt ? format(v.capturedAt, 'HH:mm:ss') : '—'} ·
                          {' '}{v.distanceToCheckpoint >= 0 ? `${Math.round(v.distanceToCheckpoint)}m` : 'no GPS'} ·
                          {' '}{v.timingStatus.replace(/_/g, ' ')}
                        </p>
                      ) : (
                        <p className="text-[10px] text-muted-foreground/70">Not verified</p>
                      )}
                    </div>
                    {v?.status && (
                      <span className={cn(
                        'rounded-md px-1.5 py-0.5 text-[9px] font-semibold',
                        v.status === 'VERIFIED' ? 'bg-violet-500/15 text-violet-600' :
                        v.status === 'FLAGGED' ? 'bg-amber-500/15 text-amber-600' :
                        v.status === 'MISSED' ? 'bg-rose-500/15 text-rose-600' :
                        'bg-slate-500/15 text-muted-foreground'
                      )}>{v.status}</span>
                    )}
                  </div>
                  {v?.photoUrl && (
                    <img src={v.photoUrl} alt={c.code} className="mt-2 h-24 w-full rounded-lg object-cover" />
                  )}
                  {v?.notes && (
                    <p className="mt-1.5 rounded bg-slate-50 p-1.5 text-[10px] text-foreground dark:bg-slate-800/50">📝 {v.notes}</p>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {/* Incidents */}
      {detail?.incidents && detail.incidents.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">Incidents Reported</p>
          <div className="space-y-2">
            {detail.incidents.map((i: any) => (
              <div key={i.id} className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-foreground">{i.type.replace(/_/g, ' ')} · {i.severity}</p>
                  <Badge variant="outline" className="text-[9px]">{i.status}</Badge>
                </div>
                <p className="mt-1 text-[10px] text-foreground">{i.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function GuardNotifications({ notifications }: { notifications: any[] }) {
  const unread = notifications.filter((n) => !n.read).length
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">Notifications {unread > 0 && <span className="text-rose-500">({unread} unread)</span>}</p>
      {notifications.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground/70">No notifications.</p> : (
        notifications.slice(0, 15).map((n) => (
          <div key={n.id} className={cn('rounded-xl border p-3', !n.read ? 'border-violet-500/30 bg-violet-500/5' : 'glass border-white/10 bg-white/5')}>
            <p className="text-sm font-medium text-foreground">{n.title}</p>
            <p className="text-[11px] text-muted-foreground">{n.message}</p>
            <p className="mt-1 text-[10px] text-muted-foreground/70">{safeDistanceToNow(n.createdAt)}</p>
          </div>
        ))
      )}
    </div>
  )
}

function GuardProfile({ guard, onSignOut }: { guard: Guard; onSignOut?: () => void }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center gap-2 rounded-2xl bg-gradient-to-br from-slate-900 to-violet-900 p-5 text-white">
        <GuardAvatar name={guard.name} color={guard.avatarColor} size="lg" />
        <p className="font-bold">{guard.name}</p>
        <p className="text-xs text-slate-300">{guard.rank} · {guard.employeeId}</p>
        <StatusBadge status={guard.status} />
      </div>
      <div className="space-y-2">
        {/* HIDDEN — Shift (uncomment to show)
        <ProfileRow icon={Activity} label="Shift" value={guard.shift} />
        */}
        {/* HIDDEN — Rating (uncomment to show)
        <ProfileRow icon={ShieldCheck} label="Rating" value={`${guard.rating.toFixed(1)} / 5.0`} />
        */}
        <ProfileRow icon={UserIcon} label="Supervisor" value={guard.supervisor?.name ?? '—'} />
        <ProfileRow icon={Radio} label="License" value={guard.licenseNumber ?? '—'} />
        <ProfileRow icon={Clock} label="Hired" value={format(guard.hireDate, 'dd MMM yyyy')} />
        {/* HIDDEN — Device (uncomment to show)
        <ProfileRow icon={Activity} label="Device" value={guard.deviceInfo ?? '—'} />
        */}
      </div>
      {onSignOut && (
        <button
          onClick={onSignOut}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-600 transition-colors hover:bg-rose-500/20 dark:text-rose-400"
        >
          <LogOut className="h-4 w-4" /> Sign Out
        </button>
      )}
    </div>
  )
}
function ProfileRow({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 glass rounded-xl border border-white/10 bg-white/5 p-3">
      <Icon className="h-4 w-4 text-muted-foreground/70" />
      <span className="flex-1 text-xs text-muted-foreground">{label}</span>
      <span className="text-sm font-medium text-foreground">{value}</span>
    </div>
  )
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
      <p className="text-lg font-bold text-foreground">{value}</p>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
    </div>
  )
}

// ─── helpers ────────────────────────────────────────────────────────────────
function getPosition(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ lat: 3.1395, lng: 101.6872, accuracy: 6 })
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => resolve({ lat: 3.1395, lng: 101.6872, accuracy: 6 }),
      { timeout: 4000 }
    )
  })
}

// Returns a GPS position near the given checkpoint (within its geofence radius),
// so the simulated guard verification succeeds. Adds small jitter for realism.
function getPositionNearCheckpoint(checkpoint: any): Promise<{ lat: number; lng: number; accuracy: number }> {
  const baseLat = checkpoint?.lat ?? 3.139
  const baseLng = checkpoint?.lng ?? 101.6869
  // Offset ~8 meters in a random direction (well within the 20m geofence)
  const angle = Math.random() * 2 * Math.PI
  const dLat = (Math.cos(angle) * 8) / 111111
  const dLng = (Math.sin(angle) * 8) / (111111 * Math.cos((baseLat * Math.PI) / 180))
  return Promise.resolve({
    lat: baseLat + dLat,
    lng: baseLng + dLng,
    accuracy: 4 + Math.random() * 4,
  })
}