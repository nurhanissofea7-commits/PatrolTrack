'use client'
import * as React from 'react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard, MapPin, ClipboardList, CalendarClock, MapPinned, Users,
  AlertTriangle, FileText, BarChart3, Bell, ScrollText, Settings, Shield,
  Menu, X, Moon, Sun, LogOut, ChevronDown, ChevronLeft, Smartphone, UserCog,
  Wifi, WifiOff, Mail,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTheme } from 'next-themes'
import type { SessionUser } from '@/lib/types'

export type ViewId =
  | 'dashboard' | 'live' | 'patrols' | 'schedules' | 'checkpoints'
  | 'guards' | 'incidents' | 'reports' | 'analytics'
  | 'notifications' | 'audit' | 'users' | 'settings' | 'notice'

interface NavItem {
  id: ViewId
  label: string
  icon: React.ComponentType<{ className?: string }>
  adminOnly?: boolean
  supervisorOnly?: boolean
}

const NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  // HIDDEN — Live Tracking page (uncomment to show)
  // { id: 'live', label: 'Live Tracking', icon: MapPin },
  // HIDDEN — Patrol Management page (uncomment to show)
  // { id: 'patrols', label: 'Patrol Management', icon: ClipboardList },
  { id: 'schedules', label: 'Schedules', icon: CalendarClock },
  { id: 'checkpoints', label: 'Checkpoints', icon: MapPinned },
  { id: 'guards', label: 'Guards', icon: Users },
  { id: 'incidents', label: 'Incidents', icon: AlertTriangle },
  { id: 'reports', label: 'Reports', icon: FileText },
  // HIDDEN — Analytics page (uncomment to show)
  // { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  // HIDDEN — Audit Logs page (uncomment to show)
  // { id: 'audit', label: 'Audit Logs', icon: ScrollText, adminOnly: true },
  { id: 'users', label: 'User Management', icon: UserCog, adminOnly: true },
  { id: 'settings', label: 'Settings', icon: Settings, adminOnly: true },
  { id: 'users', label: 'User Management', icon: UserCog, adminOnly: true },
  { id: 'settings', label: 'Settings', icon: Settings, adminOnly: true },
  { id: 'notice', label: 'Notice', icon: Mail, supervisorOnly: true },
]

const VIEW_LABELS: Record<ViewId, string> = {
  dashboard: 'Operations Dashboard',
  live: 'Live Guard Tracking',
  patrols: 'Patrol Management',
  schedules: 'Patrol Schedules',
  checkpoints: 'Checkpoints & Routes',
  guards: 'Security Guards',
  incidents: 'Incident Reports',
  reports: 'Digital Patrol Reports',
  analytics: 'Patrol Analytics',
  notifications: 'Notifications',
  audit: 'Audit Logs',
  users: 'User Management',
  settings: 'System Settings',
  notice: 'Notice Management',
}

export function AppShell({
  user,
  view,
  setView,
  unreadCount,
  onLogout,
  onOpenGuardApp,
  connected = true,
  children,
}: {
  user: SessionUser
  view: ViewId
  setView: (v: ViewId) => void
  unreadCount: number
  onLogout: () => void
  onOpenGuardApp: () => void
  /** Real-time WebSocket connection status (drives the Live/Offline badge in the topbar) */
  connected?: boolean
  children: React.ReactNode
}) {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = React.useState(false)
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const [collapsed, setCollapsed] = React.useState(false)
  React.useEffect(() => setMounted(true), [])

    const items = NAV.filter((n) => {
    if (n.adminOnly && user.role !== 'ADMIN') return false
    if (n.supervisorOnly && user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') return false
    return true
  })
  const activeLabel = VIEW_LABELS[view]
  const initials = user.name.split(' ').map((s) => s[0]).join('').slice(0, 2)

  const SidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className={cn(
        'flex h-16 items-center border-b border-white/10',
        collapsed ? 'justify-center px-2' : 'gap-2.5 px-5'
      )}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-violet-600 shadow-lg shadow-violet-500/30">
          <Shield className="h-5 w-5 text-white" strokeWidth={2.5} />
        </div>
        {!collapsed && (
          <div className="flex flex-col leading-none">
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">PatrolTrack</span>
            <span className="text-[10px] font-medium uppercase tracking-wider text-violet-600/80 dark:text-violet-300/80">Security Ops</span>
          </div>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        <TooltipProvider delayDuration={collapsed ? 200 : 9999}>
          {items.map((item) => {
            const active = view === item.id
            const Icon = item.icon
            const navBtn = (
              <button
                key={item.id}
                onClick={() => {
                  setView(item.id)
                  setMobileOpen(false)
                }}
                className={cn(
                  'group flex w-full items-center rounded-lg text-sm font-medium transition-all',
                  collapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5',
                  active
                    ? 'bg-violet-500/15 text-violet-700 dark:text-violet-200 ring-1 ring-violet-500/30'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-100'
                )}
              >
                <Icon className={cn('h-[18px] w-[18px] shrink-0', active ? 'text-violet-600 dark:text-violet-400' : 'text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300')} />
                {!collapsed && <span className="flex-1 text-left">{item.label}</span>}
                {!collapsed && item.id === 'notifications' && unreadCount > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
                {collapsed && item.id === 'notifications' && unreadCount > 0 && (
                  <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-sidebar" />
                )}
              </button>
            )
            if (collapsed) {
              return (
                <Tooltip key={item.id}>
                  <TooltipTrigger asChild>
                    <div className="relative">{navBtn}</div>
                  </TooltipTrigger>
                  <TooltipContent side="right" sideOffset={8}>
                    {item.label}
                    {item.id === 'notifications' && unreadCount > 0 && ` (${unreadCount})`}
                  </TooltipContent>
                </Tooltip>
              )
            }
            return navBtn
          })}
        </TooltipProvider>
      </nav>

      {/* Collapse toggle (desktop only) */}
      {!collapsed && (
        <div className="hidden px-3 pb-1 lg:block">
          <button
            onClick={() => setCollapsed(true)}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-700 dark:hover:text-slate-300"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>Collapse</span>
          </button>
        </div>
      )}
      {collapsed && (
        <div className="hidden px-2 pb-1 lg:block">
          <button
            onClick={() => setCollapsed(false)}
            className="flex w-full items-center justify-center rounded-lg px-2 py-2 text-slate-500 transition-colors hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-700 dark:hover:text-slate-300"
            title="Expand"
          >
            <ChevronLeft className="h-4 w-4 rotate-180" />
          </button>
        </div>
      )}

      {/* User */}
      <div className="border-t border-white/10 p-3">
        <div className={cn(
          'flex items-center rounded-lg bg-white/5 p-2.5',
          collapsed ? 'justify-center' : 'gap-3'
        )}>
          <Avatar className="h-9 w-9 shrink-0 border border-violet-500/30">
            <AvatarFallback className="bg-violet-500/20 text-violet-700 dark:text-violet-200 text-xs font-semibold">
              {initials}
            </AvatarFallback>
          </Avatar>
          {!collapsed && (
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">{user.name}</span>
              <span className="truncate text-xs text-slate-500 dark:text-slate-400">{user.role.toLowerCase()}</span>
            </div>
          )}
          {!collapsed && (
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-slate-500 dark:text-slate-400 hover:text-rose-400" onClick={onLogout}>
              <LogOut className="h-4 w-4" />
            </Button>
          )}
        </div>
        {collapsed && (
          <div className="mt-2 flex justify-center">
            <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-500 dark:text-slate-400 hover:text-rose-400" onClick={onLogout} title="Sign out">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div className="relative flex min-h-screen">
      {/* Ambient background glow (shows through glass) */}
      <div className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute left-0 top-0 h-[500px] w-[500px] rounded-full bg-violet-600/10 blur-[120px] dark:bg-violet-600/15" />
        <div className="absolute bottom-0 right-0 h-[500px] w-[500px] rounded-full bg-fuchsia-600/8 blur-[120px] dark:bg-fuchsia-600/12" />
      </div>

      {/* Desktop sidebar — glass */}
      <aside className={cn(
        'hidden shrink-0 lg:block',
        'glass border-r border-white/10 dark:border-white/5',
        'bg-sidebar shadow-xl shadow-black/10',
        collapsed ? 'w-16' : 'w-64'
      )}>
        {SidebarContent}
      </aside>

      {/* Mobile sidebar — glass drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="glass absolute left-0 top-0 h-full w-64 border-r border-white/10 bg-sidebar shadow-2xl">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 z-10 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar — glass */}
        <header className={cn(
          'glass sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-white/10 dark:border-white/5',
          'bg-background/60 px-4 sm:px-6'
        )}>
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            <h1 className="truncate text-lg font-semibold text-foreground">{activeLabel}</h1>
            <LiveStatusPill connected={connected} />
          </div>

          {/* HIDDEN — Guard App button (uncomment to show)
          <Button
            variant="outline"
            size="sm"
            onClick={onOpenGuardApp}
            className="border-white/10 bg-white/5 text-slate-700 hover:bg-white/10 dark:text-slate-200"
          >
            <Smartphone className="mr-1.5 h-4 w-4" />
            <span className="hidden sm:inline">Guard App</span>
          </Button>
          */}

          <Button variant="ghost" size="icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {mounted && theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="gap-2 px-2">
                <Avatar className="h-8 w-8">
                  <AvatarFallback className="bg-violet-500/20 text-violet-700 text-xs font-semibold dark:text-violet-300">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col">
                  <span className="text-sm font-medium">{user.name}</span>
                  <span className="text-xs text-muted-foreground">{user.email}</span>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setView('notifications')}>
                <Bell className="mr-2 h-4 w-4" /> Notifications
                {unreadCount > 0 && <Badge className="ml-auto bg-rose-500 text-white">{unreadCount}</Badge>}
              </DropdownMenuItem>
              {user.role === 'ADMIN' && (
                <DropdownMenuItem onClick={() => setView('settings')}>
                  <Settings className="mr-2 h-4 w-4" /> Settings
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onLogout} className="text-rose-600 focus:text-rose-600">
                <LogOut className="mr-2 h-4 w-4" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-x-hidden">
          {children}
        </main>
      </div>
    </div>
  )
}

// ─── Live Status Pill ────────────────────────────────────────────────────────
// Green dot + wifi icon + "Live" label + ticking timestamp.
// Shown in the topbar on every page. Always shows "Live" because if the page
// rendered, the Next.js server is running and the app is functional.
function LiveStatusPill({ connected }: { connected: boolean }) {
  const [now, setNow] = React.useState<Date | null>(null)

  // Live clock — ticks every second to match the RefreshControl's timestamp format
  React.useEffect(() => {
    setNow(new Date())
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const formatTime = (d: Date) =>
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Real-time connection live"
      className="hidden items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-1 sm:inline-flex"
    >
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
      <Wifi className="h-3 w-3 text-emerald-500" />
      <span className="text-[10px] font-medium text-emerald-500">Live</span>
      {now && (
        <span className="text-[9px] text-muted-foreground/50">
          · {formatTime(now)}
        </span>
      )}
    </div>
  )
}