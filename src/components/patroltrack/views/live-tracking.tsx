'use client'
import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard } from '../shared'
import { LiveMap } from '../live-map'
import { GuardAvatar } from '../guard-avatar'
import { StatusBadge } from '../status-badges'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Clock, Radio, ShieldAlert } from 'lucide-react'
import { safeDistanceToNow } from '@/lib/dates'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import type { LiveGuard } from '@/lib/types'

export function LiveTrackingView({ liveGuards: realtimeGuards, sosAlert }: { liveGuards: LiveGuard[]; sosAlert: any | null }) {
  const [selected, setSelected] = React.useState<string | null>(null)
  const autoRefresh = useAutoRefresh('live', 5000, ['guards', 'routes'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false
  const { data: routesData } = useQuery({ queryKey: ['routes'], queryFn: api.routes, refetchInterval: refreshInterval })
  const { data: guardsData } = useQuery({ queryKey: ['guards'], queryFn: api.guards, refetchInterval: refreshInterval })

  // Gather checkpoints from all routes for the map
  const allCheckpoints = React.useMemo(() => {
    const routes = routesData?.routes ?? []
    return routes.flatMap((r) => r.checkpoints.map((c) => ({ ...c, routeName: r.name })))
  }, [routesData])

  // Use ONLY Firebase API guards (with GPS coordinates) to avoid duplicates.
  // The API refreshes every 5 seconds, so positions stay current.
  const liveGuards = React.useMemo(() => {
    return (guardsData?.guards ?? [])
      .filter((g) => g.currentLat != null && g.currentLng != null)
      .map((g) => ({
        guardId: g.id,
        guardName: g.name,
        lat: g.currentLat!,
        lng: g.currentLng!,
        accuracy: g.currentAccuracy ?? 6,
        status: g.status,
        patrolId: null,
        routeName: null,
        battery: g.batteryLevel ?? 100,
        lastUpdate: g.lastLocationAt ? new Date(g.lastLocationAt).getTime() : Date.now(),
      }))
  }, [guardsData])

  // Sort: active patrol first, then on duty, then others
  const sortedGuards = React.useMemo(() => {
    const order: Record<string, number> = { ON_PATROL: 0, ON_DUTY: 1, EMERGENCY: 2, DELAYED: 3, BREAK: 4, OFF_DUTY: 5, OFFLINE: 6 }
    return [...liveGuards].sort((a, b) => (order[a.status] ?? 99) - (order[b.status] ?? 99))
  }, [liveGuards])

  const selectedGuard = sortedGuards.find((g) => g.guardId === selected) ?? null

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <RefreshControl
          intervalMs={autoRefresh.intervalMs}
          onIntervalChange={autoRefresh.updateInterval}
          onManualRefresh={autoRefresh.manualRefresh}
          lastUpdated={autoRefresh.lastUpdated}
          isRefreshing={autoRefresh.isRefreshing}
          connectionOk={autoRefresh.connectionOk}
          isEnabled={autoRefresh.isEnabled}
        />
      </div>
      {sosAlert && (
        <div className="flex items-center gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 ring-1 ring-rose-500/30">
          <ShieldAlert className="h-8 w-8 animate-pulse text-rose-600" />
          <div className="flex-1">
            <p className="font-bold text-rose-700 dark:text-rose-300">⚠ EMERGENCY SOS — {sosAlert.guardName}</p>
            <p className="text-sm text-rose-600 dark:text-rose-400/90">
              Activated at {sosAlert.locationLabel ?? `${sosAlert.lat?.toFixed(5)}, ${sosAlert.lng?.toFixed(5)}`} · GPS accuracy {sosAlert.accuracy?.toFixed(1)}m
            </p>
          </div>
          <span className="rounded-full bg-rose-600 px-3 py-1 text-xs font-bold text-white">ACTIVE</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Map */}
        <div className="lg:col-span-2">
          <SectionCard
            title="Live Guard Tracking Map"
            description="Real-time GPS positions of all active guards"
          >
            <LiveMap
              checkpoints={allCheckpoints}
              liveGuards={sortedGuards}
              selectedGuardId={selected}
              onSelectGuard={setSelected}
              showGeofences
              showRoutePath={false}
              className="h-[560px]"
            />
          </SectionCard>
        </div>

        {/* Guard list + detail */}
        <div className="space-y-4">
          <SectionCard title="Active Guards" description={`${sortedGuards.length} guards on map`}>
            <ScrollArea className="h-[260px] pr-3">
              <div className="space-y-2">
                {sortedGuards.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground/70">No guards with GPS data yet.</p>
                ) : (
                  sortedGuards.map((g) => (
                    <button
                      key={g.guardId}
                      onClick={() => setSelected(g.guardId)}
                      className={`flex w-full items-center gap-3 rounded-lg border p-2.5 text-left transition-colors ${
                        selected === g.guardId
                          ? 'border-violet-500/40 bg-violet-500/10'
                          : 'glass border border-white/10 bg-white/5 hover:border-white/20'
                      }`}
                    >
                      <GuardAvatar name={g.guardName} color="violet" size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{g.guardName}</p>
                        <p className="truncate text-xs text-muted-foreground">{g.routeName ?? g.status.replace(/_/g, ' ').toLowerCase()}</p>
                      </div>
                      <StatusBadge status={g.status} />
                    </button>
                  ))
                )}
              </div>
            </ScrollArea>
          </SectionCard>

          {selectedGuard ? (
            <SectionCard title="Guard Details" description="Live status">
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <GuardAvatar name={selectedGuard.guardName} color="violet" size="lg" />
                  <div>
                    <p className="font-semibold text-foreground">{selectedGuard.guardName}</p>
                    <StatusBadge status={selectedGuard.status} />
                  </div>
                </div>
                <div className="glass rounded-lg border border-white/10 bg-white/5 p-3">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" />
                    Last update: {safeDistanceToNow(selectedGuard.lastUpdate)}
                  </p>
                  {selectedGuard.routeName && (
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Radio className="h-3.5 w-3.5" />
                      Patrol: {selectedGuard.routeName}
                    </p>
                  )}
                </div>
              </div>
            </SectionCard>
          ) : (
            <SectionCard title="Guard Details" description="Select a guard from the map or list">
              <p className="py-6 text-center text-sm text-muted-foreground/70">Click a guard on the map to view live status.</p>
            </SectionCard>
          )}
        </div>
      </div>
    </div>
  )
}