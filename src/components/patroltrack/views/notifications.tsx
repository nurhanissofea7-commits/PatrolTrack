'use client'
import * as React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard, EmptyState, LoadingState } from '../shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from '@/components/ui/alert-dialog'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import {
  Bell, Check, Siren, AlertTriangle, ClipboardCheck, Clock, ShieldCheck, Radio, Volume2,
  Search, Archive, Trash2, MoreVertical, Eye, CheckCheck, AlertOctagon, Info, CheckCircle2, Navigation,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { safeDistanceToNow } from '@/lib/dates'
import { toast } from 'sonner'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import type { AppNotification } from '@/lib/types'

// Extract guard name from notification message
// Patterns: "Ahmad Rahman activated SOS...", "Ahmad Rahman started patrol...", etc.
function extractGuardName(message: string): string | null {
  if (!message) return null
  const verbs = [' activated ', ' started ', ' completed ', ' submitted ', ' reported ', ' verified ', ' ended ']
  for (const verb of verbs) {
    const idx = message.indexOf(verb)
    if (idx > 0) {
      const name = message.substring(0, idx).trim()
      // Filter out non-name prefixes like "Guard —"
      if (name && !name.startsWith('Guard') && name.length > 2) return name
    }
  }
  return null
}

// Category config — maps notification types to visual categories
const CATEGORY_CONFIG: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; color: string; badge: string }> = {
  emergency: { label: 'Emergency', icon: AlertOctagon, color: 'text-rose-500', badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 ring-rose-500/25' },
  warning: { label: 'Warning', icon: AlertTriangle, color: 'text-amber-500', badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-amber-500/25' },
  information: { label: 'Information', icon: Info, color: 'text-sky-500', badge: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 ring-sky-500/25' },
  success: { label: 'Success', icon: CheckCircle2, color: 'text-violet-500', badge: 'bg-violet-500/15 text-violet-600 dark:text-violet-400 ring-violet-500/25' },
}

// Type → icon mapping (individual notification icons)
const TYPE_ICON: Record<string, { icon: React.ComponentType<{ className?: string }>; color: string }> = {
  SOS: { icon: Siren, color: 'text-rose-600 bg-rose-500/15' },
  INCIDENT: { icon: AlertTriangle, color: 'text-amber-600 bg-amber-500/15' },
  MISSED_CHECKPOINT: { icon: AlertTriangle, color: 'text-rose-600 bg-rose-500/15' },
  LATE_CHECKPOINT: { icon: Clock, color: 'text-amber-600 bg-amber-500/15' },
  INVALID_VERIFICATION: { icon: ShieldCheck, color: 'text-rose-600 bg-rose-500/15' },
  SUSPICIOUS: { icon: ShieldCheck, color: 'text-amber-600 bg-amber-500/15' },
  PATROL_STARTING: { icon: Radio, color: 'text-sky-600 bg-sky-500/15' },
  PATROL_COMPLETE: { icon: ClipboardCheck, color: 'text-violet-600 bg-violet-500/15' },
  GUARD_OFFLINE: { icon: Radio, color: 'text-slate-500 bg-slate-500/15' },
  ANNOUNCEMENT: { icon: Volume2, color: 'text-violet-600 bg-violet-500/15' },
}

// Priority config
const PRIORITY_CONFIG: Record<string, { label: string; badge: string }> = {
  CRITICAL: { label: 'Critical', badge: 'bg-rose-500 text-white' },
  HIGH: { label: 'High', badge: 'bg-amber-500 text-white' },
  NORMAL: { label: 'Normal', badge: 'bg-slate-500/20 text-slate-600 dark:text-slate-300' },
  LOW: { label: 'Low', badge: 'bg-slate-500/15 text-slate-500' },
}

type TabId = 'all' | 'unread' | 'emergency' | 'warning' | 'information' | 'success' | 'archived'

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'all', label: 'All', icon: Bell },
  { id: 'unread', label: 'Unread', icon: Eye },
  { id: 'emergency', label: 'Emergency', icon: AlertOctagon },
  { id: 'warning', label: 'Warning', icon: AlertTriangle },
  { id: 'information', label: 'Information', icon: Info },
  { id: 'success', label: 'Success', icon: CheckCircle2 },
  { id: 'archived', label: 'Archived', icon: Archive },
]

export function NotificationsView({ onNavigate }: { onNavigate?: (v: 'live' | 'patrols' | 'incidents' | 'guards') => void }) {
  const qc = useQueryClient()
  const [tab, setTab] = React.useState<TabId>('all')
  const [search, setSearch] = React.useState('')
  const [priorityFilter, setPriorityFilter] = React.useState<string>('ALL')
  const [deleteId, setDeleteId] = React.useState<string | null>(null)
  const [expandedId, setExpandedId] = React.useState<string | null>(null)
  const [emergencyDetail, setEmergencyDetail] = React.useState<AppNotification | null>(null)

  // Build filter from current tab + search + priority
  const filter = React.useMemo(() => {
    const f: { category?: string; unread?: boolean; archived?: boolean; q?: string; priority?: string } = {}
    if (tab === 'unread') f.unread = true
    else if (tab === 'archived') f.archived = true
    else if (tab === 'emergency') f.category = 'emergency'
    else if (tab === 'warning') f.category = 'warning'
    else if (tab === 'information') f.category = 'information'
    else if (tab === 'success') f.category = 'success'
    if (search.trim()) f.q = search.trim()
    if (priorityFilter !== 'ALL') f.priority = priorityFilter
    return f
  }, [tab, search, priorityFilter])

  const autoRefresh = useAutoRefresh('notifications', 10000, ['notifications'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false
  const { data, isLoading } = useQuery({
    queryKey: ['notifications', filter],
    queryFn: () => api.notifications(filter),
    refetchInterval: refreshInterval,
  })
  const notifications = data?.notifications ?? []
  const counts = data?.counts ?? { total: 0, unread: 0, critical: 0, archived: 0 }

  // Mutations
  const markReadMutation = useMutation({
    mutationFn: (id: string) => api.markRead(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })

  const markAllMutation = useMutation({
    mutationFn: () => api.markAllRead(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      toast.success('All notifications marked as read')
    },
  })

  const archiveMutation = useMutation({
    mutationFn: (id: string) => api.archiveNotification(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      toast.success('Notification archived')
    },
  })

  const unarchiveMutation = useMutation({
    mutationFn: (id: string) => api.unarchiveNotification(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      toast.success('Notification restored')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteNotification(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      toast.success('Notification deleted')
      setDeleteId(null)
    },
  })

  return (
    <div className="space-y-4 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Smart Notification Centre</h2>
          <p className="text-sm text-muted-foreground">Real-time alerts, incidents and system notifications</p>
        </div>
        <div className="flex items-center gap-3">
          <RefreshControl
            intervalMs={autoRefresh.intervalMs}
            onIntervalChange={autoRefresh.updateInterval}
            onManualRefresh={autoRefresh.manualRefresh}
            lastUpdated={autoRefresh.lastUpdated}
            isRefreshing={autoRefresh.isRefreshing}
            connectionOk={autoRefresh.connectionOk}
            isEnabled={autoRefresh.isEnabled}
          />
          {counts.unread > 0 && (
            <Button size="sm" onClick={() => markAllMutation.mutate()} disabled={markAllMutation.isPending} className="bg-violet-600 hover:bg-violet-700">
              <CheckCheck className="mr-1.5 h-4 w-4" /> Mark all read ({counts.unread})
            </Button>
          )}
        </div>
      </div>

      {/* Counter cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <CounterCard icon={Bell} label="Total" value={counts.total} tone="slate" />
        <CounterCard icon={Eye} label="Unread" value={counts.unread} tone="violet" />
        <CounterCard icon={AlertOctagon} label="Critical" value={counts.critical} tone="rose" />
        <CounterCard icon={Archive} label="Archived" value={counts.archived} tone="amber" />
      </div>

      {/* Search + Priority filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search notifications by title, message or type..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger className="w-[140px]">
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Priorities</SelectItem>
            <SelectItem value="CRITICAL">Critical</SelectItem>
            <SelectItem value="HIGH">High</SelectItem>
            <SelectItem value="NORMAL">Normal</SelectItem>
            <SelectItem value="LOW">Low</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Category tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const isActive = tab === t.id
          const Icon = t.icon
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all',
                isActive
                  ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-1 ring-violet-500/30'
                  : 'glass border border-white/10 bg-white/5 text-muted-foreground hover:text-foreground hover:border-violet-500/30'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          )
        })}
      </div>

      {/* Notification list */}
      {isLoading ? (
        <LoadingState rows={5} />
      ) : notifications.length === 0 ? (
        <SectionCard>
          <EmptyState
            icon={tab === 'archived' ? Archive : Bell}
            title={tab === 'archived' ? 'No archived notifications' : 'No notifications'}
            description={search ? 'Try a different search term' : tab === 'unread' ? 'All caught up!' : 'Notifications will appear here when events occur'}
          />
        </SectionCard>
      ) : (
        <div className="space-y-2">
          {notifications.map((n) => (
            <NotificationCard
              key={n.id}
              n={n}
              expanded={expandedId === n.id}
              onToggleExpand={() => setExpandedId(expandedId === n.id ? null : n.id)}
              onMarkRead={() => markReadMutation.mutate(n.id)}
              onArchive={() => archiveMutation.mutate(n.id)}
              onUnarchive={() => unarchiveMutation.mutate(n.id)}
              onDelete={() => setDeleteId(n.id)}
              onNavigate={onNavigate}
              onShowEmergencyDetail={() => setEmergencyDetail(n)}
            />
          ))}
        </div>
      )}

      {/* Delete confirmation dialog */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this notification?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the notification. This action cannot be undone.
              Consider archiving instead if you want to keep the record.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteId && deleteMutation.mutate(deleteId)}
              className="bg-rose-600 hover:bg-rose-700"
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? 'Deleting...' : 'Delete Permanently'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Emergency detail dialog — for SOS notifications */}
      <Dialog open={!!emergencyDetail} onOpenChange={(open) => !open && setEmergencyDetail(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600">
              <AlertOctagon className="h-5 w-5" /> Emergency Alert Details
            </DialogTitle>
            <DialogDescription>Detailed information about this emergency notification</DialogDescription>
          </DialogHeader>
          {emergencyDetail && (
            <div className="space-y-3">
              <div className="glass rounded-lg border border-rose-500/30 bg-rose-500/5 p-4">
                <div className="flex items-center gap-2">
                  <Siren className="h-5 w-5 text-rose-500" />
                  <p className="font-bold text-foreground">{emergencyDetail.title}</p>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{emergencyDetail.message}</p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Type</p>
                  <p className="font-medium text-foreground">{emergencyDetail.type.replace(/_/g, ' ')}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Priority</p>
                  <p className="font-medium text-rose-600">{emergencyDetail.priority}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Timestamp</p>
                  <p className="font-medium text-foreground">{safeDistanceToNow(emergencyDetail.createdAt)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Status</p>
                  <Badge variant="outline" className="border-rose-500/30 text-rose-600">Active</Badge>
                </div>
                {emergencyDetail.relatedId && (
                  <div className="col-span-2">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Related ID</p>
                    <p className="font-medium text-foreground">{emergencyDetail.relatedId}</p>
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                {onNavigate && (
                  <Button className="flex-1 bg-violet-600 hover:bg-violet-700" onClick={() => { onNavigate('live'); setEmergencyDetail(null) }}>
                    View on Live Map
                  </Button>
                )}
                <Button variant="outline" className="flex-1" onClick={() => setEmergencyDetail(null)}>
                  Close
                </Button>
              </div>
              <p className="text-center text-[10px] text-muted-foreground/50">
                This emergency will remain active until acknowledged by a supervisor.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ─── Counter Card ───────────────────────────────────────────────────────────
function CounterCard({ icon: Icon, label, value, tone }: {
  icon: React.ComponentType<{ className?: string }>; label: string; value: number; tone: string
}) {
  const toneClass = tone === 'rose' ? 'text-rose-500' : tone === 'violet' ? 'text-violet-500' : tone === 'amber' ? 'text-amber-500' : 'text-slate-400'
  return (
    <div className="glass flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
      <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg bg-white/5', toneClass)}>
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <p className="text-xl font-bold text-foreground">{value}</p>
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      </div>
    </div>
  )
}

// ─── Notification Card ──────────────────────────────────────────────────────
function NotificationCard({ n, expanded, onToggleExpand, onMarkRead, onArchive, onUnarchive, onDelete, onNavigate, onShowEmergencyDetail }: {
  n: AppNotification
  expanded: boolean
  onToggleExpand: () => void
  onMarkRead: () => void
  onArchive: () => void
  onUnarchive: () => void
  onDelete: () => void
  onNavigate?: (v: 'live' | 'patrols' | 'incidents' | 'guards') => void
  onShowEmergencyDetail?: () => void
}) {
  const meta = TYPE_ICON[n.type] ?? TYPE_ICON.ANNOUNCEMENT
  const Icon = meta.icon
  const category = n.category ?? 'information'
  const catConfig = CATEGORY_CONFIG[category] ?? CATEGORY_CONFIG.information
  const CatIcon = catConfig.icon
  const priority = PRIORITY_CONFIG[n.priority] ?? PRIORITY_CONFIG.NORMAL
  const isEmergency = category === 'emergency'
  const isArchived = n.archived === true

  // Determine navigation target based on notification type
  const getNavTarget = (): 'live' | 'patrols' | 'incidents' | 'guards' | null => {
    if (n.type === 'SOS') return 'live'
    if (n.type === 'INCIDENT') return 'incidents'
    if (n.type === 'PATROL_STARTING' || n.type === 'PATROL_COMPLETE' || n.type === 'MISSED_CHECKPOINT' || n.type === 'LATE_CHECKPOINT' || n.type === 'INVALID_VERIFICATION') return 'patrols'
    if (n.type === 'GUARD_OFFLINE') return 'guards'
    return null
  }
  const navTarget = getNavTarget()

  return (
    <div
      className={cn(
        'glass rounded-xl border p-4 transition-all',
        isEmergency
          ? 'border-rose-500/40 bg-rose-500/5 ring-1 ring-rose-500/20'
          : !n.read
            ? 'border-violet-500/30 bg-violet-500/5'
            : 'border-white/10 bg-white/5 hover:border-violet-500/20'
      )}
    >
      <div className="flex items-start gap-3">
        {/* Icon */}
        <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', meta.color)}>
          <Icon className="h-5 w-5" />
        </div>

        {/* Content */}
        <div className="min-w-0 flex-1">
          {/* Title row */}
          <div className="flex items-center justify-between gap-2">
            <p className={cn('truncate text-sm', !n.read ? 'font-bold text-foreground' : 'font-medium text-foreground')}>
              {n.title}
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              {!n.read && <span className="h-2 w-2 rounded-full bg-violet-500" />}
              {isArchived && <Badge variant="outline" className="text-[9px] text-muted-foreground"><Archive className="mr-1 h-2.5 w-2.5" />Archived</Badge>}
            </div>
          </div>

          {/* Message */}
          <p className={cn('mt-1 text-xs text-muted-foreground', expanded ? '' : 'line-clamp-2')}>
            {n.message}
          </p>

          {/* Meta row — category, priority, timestamp */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className={cn('glass inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1', catConfig.badge)}>
              <CatIcon className="h-2.5 w-2.5" />
              {catConfig.label}
            </span>
            <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider', priority.badge)}>
              {priority.label}
            </span>
            <span className="text-[10px] text-muted-foreground/70">
              {safeDistanceToNow(n.createdAt)}
            </span>
            {n.audience && n.audience !== 'SUPERVISOR' && (
              <span className="text-[10px] text-muted-foreground/50">· {n.audience}</span>
            )}
          </div>

          {/* Expanded details */}
          {expanded && (
            <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Type</p>
                  <p className="font-medium text-foreground">{n.type.replace(/_/g, ' ')}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Guard</p>
                  <p className="font-medium text-foreground">{extractGuardName(n.message) ?? '—'}</p>
                </div>
              </div>
              {/* Deep-link navigation buttons — HIDDEN (uncomment to show)
              <div className="flex gap-2">
                {isEmergency && onShowEmergencyDetail && (
                  <Button size="sm" variant="outline" className="flex-1 border-rose-500/30 text-rose-600 hover:bg-rose-500/10" onClick={onShowEmergencyDetail}>
                    <AlertOctagon className="mr-1.5 h-3.5 w-3.5" /> Emergency Details
                  </Button>
                )}
                {navTarget && onNavigate && (
                  <Button size="sm" variant="outline" className="flex-1" onClick={() => onNavigate(navTarget)}>
                    View {navTarget === 'live' ? 'on Live Map' : navTarget === 'incidents' ? 'Incident' : navTarget === 'patrols' ? 'Patrol' : 'Guards'}
                  </Button>
                )}
              </div>
              */}
            </div>
          )}
        </div>

        {/* Action menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onToggleExpand}>
              <Eye className="mr-2 h-3.5 w-3.5" /> {expanded ? 'Hide details' : 'View details'}
            </DropdownMenuItem>
            {/* HIDDEN — View emergency details (uncomment to show)
            {isEmergency && onShowEmergencyDetail && (
              <DropdownMenuItem onClick={onShowEmergencyDetail} className="text-rose-600 focus:text-rose-600">
                <AlertOctagon className="mr-2 h-3.5 w-3.5" /> View emergency details
              </DropdownMenuItem>
            )}
            */}
            {/* HIDDEN — Go to navigation (uncomment to show)
            {navTarget && onNavigate && (
              <DropdownMenuItem onClick={() => onNavigate(navTarget)}>
                <Navigation className="mr-2 h-3.5 w-3.5" /> Go to {navTarget === 'live' ? 'Live Map' : navTarget === 'incidents' ? 'Incidents' : navTarget === 'patrols' ? 'Patrols' : 'Guards'}
              </DropdownMenuItem>
            )}
            */}
            {!n.read && (
              <DropdownMenuItem onClick={onMarkRead}>
                <Check className="mr-2 h-3.5 w-3.5" /> Mark as read
              </DropdownMenuItem>
            )}
            {isArchived ? (
              <DropdownMenuItem onClick={onUnarchive}>
                <Archive className="mr-2 h-3.5 w-3.5" /> Restore
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={onArchive}>
                <Archive className="mr-2 h-3.5 w-3.5" /> Archive
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onDelete} className="text-rose-600 focus:text-rose-600">
              <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}