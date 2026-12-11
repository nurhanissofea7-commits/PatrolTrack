'use client'
import * as React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard, EmptyState, LoadingState } from '../shared'
import { LiveMap } from '../live-map'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { MapPinned, Clock, Ruler, ArrowRight, Plus, Pencil, Trash2, QrCode, MapPin, Crosshair, Search, X, CheckCircle2, Navigation, AlertCircle, Settings2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { QRCodeSVG } from 'qrcode.react'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import type { PatrolRoute, Checkpoint, SessionUser } from '@/lib/types'

// UiTM Arau reference locations
const UITM_ARAU_LOCATIONS = [
  { name: 'STAR Complex', lat: 6.452373, lng: 100.279730 },
  { name: 'Sport Complex', lat: 6.452129, lng: 100.275342 },
  { name: 'Library', lat: 6.450149, lng: 100.277632 },
  { name: 'Main Hall', lat: 6.449253, lng: 100.277265 },
  { name: 'Student Lounge', lat: 6.449103, lng: 100.280346 },
  { name: 'Main Gate', lat: 6.445044, lng: 100.274549 },
  { name: 'Girls College', lat: 6.449386, lng: 100.283980 },
  { name: 'Boys College', lat: 6.449080, lng: 100.281709 },
  { name: 'Rumah', lat: 4.823931442206705, lng: 100.7286876373423 },
]

export function CheckpointsView({ currentUser }: { currentUser: SessionUser }) {
  const qc = useQueryClient()
  const [activeTab, setActiveTab] = React.useState<'routes' | 'locations'>('routes')
  const [cpSearch, setCpSearch] = React.useState('')
  const [cpFilter, setCpFilter] = React.useState<string>('all')
  // Auto-refresh: 30 second default, invalidates routes (checkpoint/route definitions)
  const autoRefresh = useAutoRefresh('checkpoints', 30000, ['routes'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false
  const { data, isLoading } = useQuery({ queryKey: ['routes'], queryFn: api.routes, refetchInterval: refreshInterval })
  const routes = data?.routes ?? []
  const allCheckpoints = routes.flatMap((r) => r.checkpoints.map((c) => ({ ...c, routeName: r.name })))
  const [selectedRouteId, setSelectedRouteId] = React.useState<string | null>(null)
  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null

  const [showAddRoute, setShowAddRoute] = React.useState(false)
  const [showAddCheckpoint, setShowAddCheckpoint] = React.useState(false)
  const [showAddStandaloneCheckpoint, setShowAddStandaloneCheckpoint] = React.useState(false)
  const [editRoute, setEditRoute] = React.useState<PatrolRoute | null>(null)
  const [editCheckpoint, setEditCheckpoint] = React.useState<Checkpoint | null>(null)
  const [deleteRouteId, setDeleteRouteId] = React.useState<string | null>(null)
  const [deleteCheckpointId, setDeleteCheckpointId] = React.useState<string | null>(null)

  const isAdmin = currentUser.role === 'ADMIN'

  // Add Route mutation — creates route AND its checkpoints
  const routeMutation = useMutation({
    mutationFn: async (body: any) => {
      const res = await api.createRoute({
        name: body.name,
        description: body.description || null,
        estimatedDurationMin: 60,
        estimatedDistanceM: 500,
        startLat: 3.139,
        startLng: 101.6869,
      })
      if (body.checkpoints && body.checkpoints.length > 0) {
        for (let i = 0; i < body.checkpoints.length; i++) {
          const cp = body.checkpoints[i]
          if (cp.code && cp.name) {
            await api.createCheckpoint({
              code: cp.code,
              name: cp.name,
              routeId: (res as any).route.id,
              lat: 3.139,
              lng: 101.6869,
              radiusM: 20,
              sequence: i + 1,
              expectedWindowMin: 15,
              description: null,
            })
          }
        }
      }
      return res
    },
    onSuccess: () => {
      toast.success('Route created with checkpoints')
      qc.invalidateQueries({ queryKey: ['routes'] })
      setShowAddRoute(false)
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // Add Checkpoint mutation
  const checkpointMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.createCheckpoint(body),
    onSuccess: () => {
      toast.success('Checkpoint created')
      qc.invalidateQueries({ queryKey: ['routes'] })
      setShowAddCheckpoint(false)
      setShowAddStandaloneCheckpoint(false)
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // Edit Route mutation
  const editRouteMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api.updateRoute(id, body),
    onSuccess: () => {
      toast.success('Route updated')
      qc.invalidateQueries({ queryKey: ['routes'] })
      setEditRoute(null)
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // Edit Checkpoint mutation
  const editCheckpointMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api.updateCheckpoint(id, body),
    onSuccess: () => {
      toast.success('Checkpoint updated')
      qc.invalidateQueries({ queryKey: ['routes'] })
      setEditCheckpoint(null)
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // Delete Route mutation
  const deleteRouteMutation = useMutation({
    mutationFn: (id: string) => api.deleteRoute(id),
    onSuccess: () => {
      toast.success('Route deleted')
      qc.invalidateQueries({ queryKey: ['routes'] })
      setDeleteRouteId(null)
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // Delete Checkpoint mutation
  const deleteCheckpointMutation = useMutation({
    mutationFn: (id: string) => api.deleteCheckpoint(id),
    onSuccess: () => {
      toast.success('Checkpoint deleted')
      qc.invalidateQueries({ queryKey: ['routes'] })
      setDeleteCheckpointId(null)
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Checkpoints & Routes</h2>
            <p className="text-sm text-muted-foreground">Manage patrol routes and their checkpoint sequences.</p>
          </div>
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
        {isAdmin && (
          <div className="flex gap-2">
            <Button onClick={() => setShowAddRoute(true)} variant="outline" size="sm">
              <Plus className="mr-1.5 h-4 w-4" /> Add Route
            </Button>
            {selectedRoute && (
              <Button onClick={() => setShowAddCheckpoint(true)} size="sm" className="bg-violet-600 hover:bg-violet-700">
                <Plus className="mr-1.5 h-4 w-4" /> Add Checkpoint
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Tab navigation */}
      <div className="flex gap-2">
        <button
          onClick={() => setActiveTab('routes')}
          className={cn(
            'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all',
            activeTab === 'routes' ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-1 ring-violet-500/30' : 'glass border border-white/10 bg-white/5 text-muted-foreground hover:text-foreground'
          )}
        >
          <MapPinned className="h-3.5 w-3.5" /> Patrol Routes
        </button>
        <button
          onClick={() => setActiveTab('locations')}
          className={cn(
            'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all',
            activeTab === 'locations' ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-1 ring-violet-500/30' : 'glass border border-white/10 bg-white/5 text-muted-foreground hover:text-foreground'
          )}
        >
          <MapPin className="h-3.5 w-3.5" /> Checkpoint Locations
        </button>
      </div>

      {/* ─── Patrol Routes Tab ──────────────────────────── */}
      {activeTab === 'routes' && (
        <>
      {isLoading ? (
        <LoadingState rows={4} />
      ) : routes.length === 0 ? (
        <SectionCard><EmptyState icon={MapPinned} title="No routes" /></SectionCard>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Route list */}
          <SectionCard title="Patrol Routes" description={`${routes.length} routes`} bodyClassName="p-0">
            <ScrollArea className="h-[600px]">
              <div className="space-y-1.5 p-3">
                {routes.map((r) => (
                  <div
                    key={r.id}
                    className={cn(
                      'group flex items-center gap-2 rounded-lg border p-3 transition-colors',
                      (selectedRoute?.id === r.id)
                        ? 'border-violet-500/40 bg-violet-500/10'
                        : 'glass border border-white/10 bg-white/5 hover:border-white/20'
                    )}
                  >
                    <button
                      onClick={() => setSelectedRouteId(r.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg glass border border-white/10 bg-white/5">
                        <MapPinned className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{r.name}</p>
                        <p className="text-[11px] text-muted-foreground">{r.checkpointCount} checkpoints</p>
                      </div>
                    </button>
                    {isAdmin && (
                      <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          onClick={() => setEditRoute(r)}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/70 hover:bg-slate-100 hover:text-violet-600 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => setDeleteRouteId(r.id)}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/70 hover:bg-rose-500/10 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </ScrollArea>
          </SectionCard>

          {/* Selected route detail */}
          {selectedRoute && (
            <div className="space-y-4 lg:col-span-2">
              <SectionCard title={selectedRoute.name} description={selectedRoute.description ?? selectedRoute.location}>
                <div className="grid gap-3 sm:grid-cols-1">
                  <InfoTile icon={MapPinned} label="Checkpoints" value={String(selectedRoute.checkpointCount)} />
                </div>
              </SectionCard>

              <SectionCard title="Checkpoint Sequence" description="Ordered list of checkpoints on this route">
                <div className="space-y-2">
                  {selectedRoute.checkpoints.map((c, i) => (
                    <CheckpointRow
                      key={c.id}
                      cp={c}
                      index={i}
                      isLast={i === selectedRoute.checkpoints.length - 1}
                      isAdmin={isAdmin}
                      onEdit={() => setEditCheckpoint(c)}
                      onDelete={() => setDeleteCheckpointId(c.id)}
                    />
                  ))}
                </div>
              </SectionCard>
            </div>
          )}
        </div>
      )}
        </>
      )}

      {/* ─── Checkpoint Locations Tab ────────────────────── */}
      {activeTab === 'locations' && (
        <div className="space-y-3">
          {/* Search + Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Search by checkpoint ID, name..." value={cpSearch} onChange={(e) => setCpSearch(e.target.value)} className="pl-9 glass" />
            </div>
            <Select value={cpFilter} onValueChange={setCpFilter}>
              <SelectTrigger className="w-[150px] glass"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Checkpoints</SelectItem>
                <SelectItem value="configured">Configured</SelectItem>
                <SelectItem value="notconfigured">Not Configured</SelectItem>
              </SelectContent>
            </Select>
            {isAdmin && (
              <Button onClick={() => setShowAddStandaloneCheckpoint(true)} variant="outline" size="sm">
                <Plus className="mr-1.5 h-4 w-4" /> Add Checkpoint
              </Button>
            )}
          </div>

          {/* Status summary bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <SummaryTile label="Total Checkpoints" value={allCheckpoints.length} icon={MapPin} tone="violet" />
            <SummaryTile label="GPS Configured" value={allCheckpoints.filter((c) => c.lat && c.lng).length} icon={CheckCircle2} tone="emerald" />
            <SummaryTile label="Pending GPS" value={allCheckpoints.filter((c) => !c.lat || !c.lng).length} icon={AlertCircle} tone="amber" />
            <SummaryTile label="Avg Radius" value={`${Math.round(allCheckpoints.reduce((s, c) => s + (c.radiusM || 0), 0) / (allCheckpoints.length || 1))}m`} icon={Ruler} tone="slate" />
          </div>

          {/* Checkpoint locations table */}
          <SectionCard bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="glass border-b border-white/10 bg-white/5">
                    <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Code</th>
                    <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Name</th>
                    <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 hidden md:table-cell">Route</th>
                    <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70 hidden lg:table-cell">Coordinates</th>
                    <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Radius</th>
                    <th className="px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Status</th>
                    {isAdmin && <th className="px-3 py-2 text-right text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const filtered = allCheckpoints.filter((cp) => {
                      if (cpSearch) {
                        const q = cpSearch.toLowerCase()
                        if (!cp.code.toLowerCase().includes(q) && !cp.name.toLowerCase().includes(q)) return false
                      }
                      if (cpFilter === 'configured' && (!cp.lat || !cp.lng)) return false
                      if (cpFilter === 'notconfigured' && cp.lat && cp.lng) return false
                      return true
                    })
                    if (filtered.length === 0) {
                      return (
                        <tr>
                          <td colSpan={isAdmin ? 7 : 6} className="px-3 py-12 text-center">
                            <div className="flex flex-col items-center gap-2 text-muted-foreground">
                              <Search className="h-8 w-8 opacity-40" />
                              <p className="text-sm font-medium">No checkpoints match your filters</p>
                              <p className="text-xs text-muted-foreground/70">Try clearing the search or changing the filter.</p>
                            </div>
                          </td>
                        </tr>
                      )
                    }
                    return filtered.map((cp) => {
                      const isConfigured = cp.lat && cp.lng
                      return (
                        <tr key={cp.id + cp.routeName} className="border-b border-white/5 transition-colors hover:bg-white/5">
                          <td className="px-3 py-2.5"><span className="font-mono text-xs font-bold text-foreground">{cp.code}</span></td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-col">
                              <span className="text-xs font-medium text-foreground">{cp.name}</span>
                              {cp.description && <span className="text-[10px] text-muted-foreground/70 truncate max-w-[200px]">{cp.description}</span>}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 hidden md:table-cell"><span className="text-xs text-muted-foreground">{cp.routeName}</span></td>
                          <td className="px-3 py-2.5 hidden lg:table-cell">
                            {isConfigured ? (
                              <div className="flex flex-col">
                                <span className="text-xs text-muted-foreground font-mono">{cp.lat.toFixed(6)}, {cp.lng.toFixed(6)}</span>
                                <a href={`https://www.google.com/maps?q=${cp.lat},${cp.lng}`} target="_blank" rel="noreferrer" className="text-[10px] text-violet-600 dark:text-violet-400 hover:underline flex items-center gap-0.5 w-fit">
                                  <MapPin className="h-2.5 w-2.5" /> View on map
                                </a>
                              </div>
                            ) : (
                              <span className="text-xs text-amber-600 dark:text-amber-400">Not Configured</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5"><span className="text-xs text-muted-foreground">{cp.radiusM}m</span></td>
                          <td className="px-3 py-2.5">
                            <span className={cn('rounded-full px-2 py-0.5 text-[9px] font-bold uppercase',
                              isConfigured ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400')}>
                              {isConfigured ? 'Configured' : 'Pending'}
                            </span>
                          </td>
                          {isAdmin && (
                            <td className="px-3 py-2.5 text-right">
                              <div className="flex items-center justify-end gap-1">
                                {!isConfigured && (
                                  <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px] text-amber-600 dark:text-amber-400 hover:bg-amber-500/10" onClick={() => setEditCheckpoint(cp)} title="Configure GPS">
                                    <Settings2 className="mr-1 h-3.5 w-3.5" /> Configure
                                  </Button>
                                )}
                                <Button variant="ghost" size="sm" className="h-7 w-7 px-0" onClick={() => setEditCheckpoint(cp)} title="Edit">
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                      )
                    })
                  })()}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {/* Add Route Dialog */}
      {showAddRoute && (
        <AddRouteDialog
          open={showAddRoute}
          onOpenChange={setShowAddRoute}
          onSubmit={(body) => routeMutation.mutate(body)}
          isLoading={routeMutation.isPending}
        />
      )}

      {/* Add Checkpoint Dialog (in-route) */}
      {showAddCheckpoint && selectedRoute && (
        <AddCheckpointDialog
          open={showAddCheckpoint}
          onOpenChange={setShowAddCheckpoint}
          routeId={selectedRoute.id}
          routeName={selectedRoute.name}
          nextSequence={(selectedRoute.checkpoints.length + 1)}
          onSubmit={(body) => checkpointMutation.mutate(body)}
          isLoading={checkpointMutation.isPending}
        />
      )}

      {/* Add Checkpoint Dialog (standalone – from Locations tab) */}
      {showAddStandaloneCheckpoint && (
        <AddCheckpointStandaloneDialog
          open={showAddStandaloneCheckpoint}
          onOpenChange={setShowAddStandaloneCheckpoint}
          routes={routes}
          nextSequenceByRoute={Object.fromEntries(routes.map((r) => [r.id, r.checkpoints.length + 1]))}
          onSubmit={(body) => checkpointMutation.mutate(body)}
          isLoading={checkpointMutation.isPending}
        />
      )}

      {/* Edit Route Dialog */}
      {editRoute && (
        <EditRouteDialog
          route={editRoute}
          onSubmit={(body) => editRouteMutation.mutate({ id: editRoute.id, body })}
          onClose={() => setEditRoute(null)}
          isLoading={editRouteMutation.isPending}
        />
      )}

      {/* Edit Checkpoint Dialog */}
      {editCheckpoint && (
        <EditCheckpointDialog
          checkpoint={editCheckpoint}
          onSubmit={(body) => editCheckpointMutation.mutate({ id: editCheckpoint.id, body })}
          onClose={() => setEditCheckpoint(null)}
          isLoading={editCheckpointMutation.isPending}
        />
      )}

      {/* Delete Route Confirmation */}
      {deleteRouteId && (
        <AlertDialog open onOpenChange={(o) => !o && setDeleteRouteId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this route?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete the route AND all its checkpoints. This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => deleteRouteMutation.mutate(deleteRouteId)}
                className="bg-rose-600 hover:bg-rose-700"
              >
                {deleteRouteMutation.isPending ? 'Deleting...' : 'Delete Route'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {/* Delete Checkpoint Confirmation */}
      {deleteCheckpointId && (
        <AlertDialog open onOpenChange={(o) => !o && setDeleteCheckpointId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this checkpoint?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete the checkpoint from the route. This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => deleteCheckpointMutation.mutate(deleteCheckpointId)}
                className="bg-rose-600 hover:bg-rose-700"
              >
                {deleteCheckpointMutation.isPending ? 'Deleting...' : 'Delete Checkpoint'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  )
}

// ─── Add Route Dialog ───────────────────────────────────────────────────────
function AddRouteDialog({ open, onOpenChange, onSubmit, isLoading }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  onSubmit: (body: Record<string, unknown>) => void
  isLoading: boolean
}) {
  const [form, setForm] = React.useState({ name: '', description: '' })
  const [checkpoints, setCheckpoints] = React.useState<{ code: string; name: string }[]>([{ code: '', name: '' }])

  const addCheckpointRow = () => setCheckpoints([...checkpoints, { code: '', name: '' }])
  const removeCheckpointRow = (index: number) => setCheckpoints(checkpoints.filter((_, i) => i !== index))
  const updateCheckpoint = (index: number, field: 'code' | 'name', value: string) => {
    const updated = [...checkpoints]
    updated[index] = { ...updated[index], [field]: value }
    setCheckpoints(updated)
  }

  const handleSubmit = () => {
    onSubmit({ name: form.name, description: form.description || null, checkpoints: checkpoints.filter((c) => c.code && c.name) })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add New Patrol Route</DialogTitle>
          <DialogDescription>Create a route and add its checkpoints all at once.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Route Name</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Night Patrol – Block C" />
          </div>
          <div className="space-y-1.5">
            <Label>Description</Label>
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Brief description of the route..." rows={2} />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Checkpoints</Label>
              <Button type="button" variant="outline" size="sm" onClick={addCheckpointRow}>
                <Plus className="mr-1 h-3.5 w-3.5" /> Add Checkpoint
              </Button>
            </div>
            <div className="space-y-2">
              {checkpoints.map((cp, index) => (
                <div key={index} className="flex items-center gap-2">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-500 text-xs font-bold text-white">{index + 1}</div>
                  <Input value={cp.code} onChange={(e) => updateCheckpoint(index, 'code', e.target.value)} placeholder="Code (e.g. C-CP01)" className="w-32 text-xs" />
                  <Input value={cp.name} onChange={(e) => updateCheckpoint(index, 'name', e.target.value)} placeholder="Name (e.g. Main Entrance)" className="flex-1 text-xs" />
                  {checkpoints.length > 1 && (
                    <button type="button" onClick={() => removeCheckpointRow(index)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground/70 hover:bg-rose-500/10 hover:text-rose-500">
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={!form.name || isLoading} className="bg-violet-600 hover:bg-violet-700">
            {isLoading ? 'Creating...' : 'Create Route'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Edit Route Dialog ──────────────────────────────────────────────────────
function EditRouteDialog({ route, onSubmit, onClose, isLoading }: {
  route: PatrolRoute
  onSubmit: (body: Record<string, unknown>) => void
  onClose: () => void
  isLoading: boolean
}) {
  const [name, setName] = React.useState(route.name)
  const [description, setDescription] = React.useState(route.description || '')

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Route</DialogTitle>
          <DialogDescription>Update the route name and description.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Route Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Description</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => onSubmit({ name, description: description || null })} disabled={!name || isLoading} className="bg-violet-600 hover:bg-violet-700">
            {isLoading ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Edit Checkpoint Dialog ─────────────────────────────────────────────────
function EditCheckpointDialog({ checkpoint, onSubmit, onClose, isLoading }: {
  checkpoint: Checkpoint
  onSubmit: (body: Record<string, unknown>) => void
  onClose: () => void
  isLoading: boolean
}) {
  const [vals, setVals] = React.useState({
    code: checkpoint.code,
    name: checkpoint.name,
    description: checkpoint.description || '',
    lat: checkpoint.lat != null ? String(checkpoint.lat) : '',
    lng: checkpoint.lng != null ? String(checkpoint.lng) : '',
    radiusM: checkpoint.radiusM != null ? String(checkpoint.radiusM) : '20',
  })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Pencil className="h-5 w-5 text-violet-500" /> Edit Checkpoint</DialogTitle>
          <DialogDescription>Update checkpoint details and GPS location.</DialogDescription>
        </DialogHeader>
        <CheckpointFormFields initial={vals} onChange={setVals} />
        <CheckpointFormFooter
          vals={vals}
          onCancel={onClose}
          onSubmit={() => onSubmit({
            code: vals.code,
            name: vals.name,
            description: vals.description || null,
            lat: parseFloat(vals.lat),
            lng: parseFloat(vals.lng),
            radiusM: parseInt(vals.radiusM),
          })}
          submitLabel="Save Changes"
          isLoading={isLoading}
        />
      </DialogContent>
    </Dialog>
  )
}

// ─── Add Checkpoint Dialog (in-route) ───────────────────────────────────────
function AddCheckpointDialog({ open, onOpenChange, routeId, routeName, nextSequence, onSubmit, isLoading }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  routeId: string
  routeName: string
  nextSequence: number
  onSubmit: (body: Record<string, unknown>) => void
  isLoading: boolean
}) {
  return (
    <CheckpointFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add New Checkpoint"
      description={`Add a checkpoint to "${routeName}". It will be sequence #${nextSequence}.`}
      submitLabel="Add Checkpoint"
      initial={{ code: '', name: '', description: '', lat: '', lng: '', radiusM: '20', expectedWindowMin: '15' }}
      onSubmit={(vals) => onSubmit({
        ...vals,
        routeId,
        sequence: nextSequence,
        expectedWindowMin: vals.expectedWindowMin ?? 15,
      })}
      isLoading={isLoading}
    />
  )
}

// ─── Add Checkpoint Dialog (standalone – from Locations tab) ────────────────
function AddCheckpointStandaloneDialog({ open, onOpenChange, routes, nextSequenceByRoute, onSubmit, isLoading }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  routes: PatrolRoute[]
  nextSequenceByRoute: Record<string, number>
  onSubmit: (body: Record<string, unknown>) => void
  isLoading: boolean
}) {
  const [routeId, setRouteId] = React.useState<string>(routes[0]?.id ?? '')
  const [vals, setVals] = React.useState<{
    code: string; name: string; description: string; lat: string; lng: string; radiusM: string; expectedWindowMin?: string
  }>({
    code: '', name: '', description: '', lat: '', lng: '', radiusM: '20', expectedWindowMin: '15',
  })
  const selectedRoute = routes.find((r) => r.id === routeId)
  const nextSeq = nextSequenceByRoute[routeId] ?? 1

  const latNum = parseFloat(vals.lat)
  const lngNum = parseFloat(vals.lng)
  const radiusNum = parseInt(vals.radiusM)
  const validLat = !isNaN(latNum) && latNum >= -90 && latNum <= 90
  const validLng = !isNaN(lngNum) && lngNum >= -180 && lngNum <= 180
  const validRadius = !isNaN(radiusNum) && radiusNum > 0
  const canSave = routeId && vals.code && vals.name && validLat && validLng && validRadius

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Plus className="h-5 w-5 text-violet-500" /> Add Checkpoint</DialogTitle>
          <DialogDescription>Create a new checkpoint and assign it to a patrol route.</DialogDescription>
        </DialogHeader>

        {routes.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <AlertCircle className="h-8 w-8 text-amber-500" />
            <p className="text-sm font-medium">No patrol routes available</p>
            <p className="text-xs text-muted-foreground/70">Create a route first on the Patrol Routes tab.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Assign to Route</Label>
              <Select value={routeId} onValueChange={setRouteId}>
                <SelectTrigger className="glass"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {routes.map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.name} ({r.checkpointCount} checkpoints)</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedRoute && (
                <p className="text-[10px] text-muted-foreground/70">Will be sequence #{nextSeq} on this route.</p>
              )}
            </div>

            <CheckpointFormFields
              initial={vals}
              onChange={setVals}
              routeName={selectedRoute?.name}
            />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            onClick={() => onSubmit({
              code: vals.code,
              name: vals.name,
              description: vals.description || null,
              lat: latNum,
              lng: lngNum,
              radiusM: radiusNum,
              routeId,
              sequence: nextSeq,
              expectedWindowMin: parseInt(vals.expectedWindowMin || '15') || 15,
            })}
            disabled={!canSave || isLoading}
            className="bg-violet-600 hover:bg-violet-700"
          >
            {isLoading ? 'Creating...' : 'Add Checkpoint'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Reusable Checkpoint Form Dialog (used by Add in-route + Edit) ──────────
function CheckpointFormDialog({ open, onOpenChange, title, description, submitLabel, initial, onSubmit, isLoading }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: React.ReactNode
  description: React.ReactNode
  submitLabel: string
  initial: { code: string; name: string; description: string; lat: string; lng: string; radiusM: string; expectedWindowMin?: string }
  onSubmit: (vals: { code: string; name: string; description: string | null; lat: number; lng: number; radiusM: number; expectedWindowMin?: number }) => void
  isLoading: boolean
}) {
  const [vals, setVals] = React.useState(initial)

  React.useEffect(() => {
    if (open) setVals(initial)
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <CheckpointFormFields
          initial={vals}
          onChange={setVals}
        />
        <CheckpointFormFooter
          vals={vals}
          onCancel={() => onOpenChange(false)}
          onSubmit={() => onSubmit({
            code: vals.code,
            name: vals.name,
            description: vals.description || null,
            lat: parseFloat(vals.lat),
            lng: parseFloat(vals.lng),
            radiusM: parseInt(vals.radiusM),
            expectedWindowMin: vals.expectedWindowMin ? parseInt(vals.expectedWindowMin) : undefined,
          })}
          submitLabel={submitLabel}
          isLoading={isLoading}
        />
      </DialogContent>
    </Dialog>
  )
}

// ─── Checkpoint Form Fields (shared between Add + Edit + Standalone) ────────
function CheckpointFormFields({ initial, onChange, routeName }: {
  initial: { code: string; name: string; description: string; lat: string; lng: string; radiusM: string; expectedWindowMin?: string }
  onChange: (vals: { code: string; name: string; description: string; lat: string; lng: string; radiusM: string; expectedWindowMin?: string }) => void
  routeName?: string
}) {
  const [refLocation, setRefLocation] = React.useState('')
  const [gpsLoading, setGpsLoading] = React.useState(false)

  const update = (patch: Partial<typeof initial>) => onChange({ ...initial, ...patch })

  const applyRefLocation = (locName: string) => {
    setRefLocation(locName)
    const loc = UITM_ARAU_LOCATIONS.find((l) => l.name === locName)
    if (loc) {
      const patch: Partial<typeof initial> = {
        lat: String(loc.lat),
        lng: String(loc.lng),
      }
      if (!initial.name || initial.name === routeName) patch.name = locName
      update(patch)
    }
  }

  const useCurrentLocation = () => {
    setGpsLoading(true)
    if (!navigator.geolocation) {
      toast.error('Geolocation not available on this device')
      setGpsLoading(false)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        update({
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
        })
        toast.success('Location captured from device GPS')
        setGpsLoading(false)
      },
      () => {
        toast.error('Could not get your location. Please enter coordinates manually.')
        setGpsLoading(false)
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  const latNum = parseFloat(initial.lat)
  const lngNum = parseFloat(initial.lng)
  const radiusNum = parseInt(initial.radiusM)
  const validLat = !isNaN(latNum) && latNum >= -90 && latNum <= 90
  const validLng = !isNaN(lngNum) && lngNum >= -180 && lngNum <= 180
  const validRadius = !isNaN(radiusNum) && radiusNum > 0

  return (
    <div className="space-y-3">
      {/* Basic Info */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Checkpoint Code</Label>
          <Input value={initial.code} onChange={(e) => update({ code: e.target.value })} className="glass" placeholder="e.g. A-CP09" />
        </div>
        <div className="space-y-1.5">
          <Label>Checkpoint Name</Label>
          <Input value={initial.name} onChange={(e) => update({ name: e.target.value })} className="glass" placeholder="e.g. Roof Access" />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Description (optional)</Label>
        <Input value={initial.description} onChange={(e) => update({ description: e.target.value })} className="glass" placeholder="Brief description..." />
      </div>

      {/* GPS Location Configuration */}
      <div className="glass rounded-xl border border-violet-500/20 bg-violet-500/5 p-3 space-y-3">
        <p className="text-[10px] font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">GPS Location Configuration</p>

        {/* Reference location selector */}
        <div className="space-y-1.5">
          <Label className="text-xs">UiTM Arau Reference Location</Label>
          <Select value={refLocation} onValueChange={applyRefLocation}>
            <SelectTrigger className="glass"><SelectValue placeholder="Select a building to auto-fill coordinates" /></SelectTrigger>
            <SelectContent>
              {UITM_ARAU_LOCATIONS.map((loc) => (
                <SelectItem key={loc.name} value={loc.name}>{loc.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Lat / Lng inputs */}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Latitude</Label>
            <Input value={initial.lat} onChange={(e) => update({ lat: e.target.value })} className={cn('glass', initial.lat && !validLat && 'border-rose-500')} placeholder="6.449386" />
            {initial.lat && !validLat && <p className="text-[9px] text-rose-600">Must be -90 to 90</p>}
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Longitude</Label>
            <Input value={initial.lng} onChange={(e) => update({ lng: e.target.value })} className={cn('glass', initial.lng && !validLng && 'border-rose-500')} placeholder="100.283980" />
            {initial.lng && !validLng && <p className="text-[9px] text-rose-600">Must be -180 to 180</p>}
          </div>
        </div>

        {/* Radius */}
        <div className="space-y-1">
          <Label className="text-xs">Allowed Verification Radius (meters)</Label>
          <Input type="number" value={initial.radiusM} onChange={(e) => update({ radiusM: e.target.value })} className={cn('glass w-24', initial.radiusM && !validRadius && 'border-rose-500')} />
          <p className="text-[9px] text-muted-foreground/70">Guards within this radius of the checkpoint can verify.</p>
        </div>

        {/* Use Current Location button */}
        <Button variant="outline" size="sm" onClick={useCurrentLocation} disabled={gpsLoading} className="w-full">
          {gpsLoading ? (
            <><div className="mr-1.5 h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-violet-500" /> Getting location...</>
          ) : (
            <><Crosshair className="mr-1.5 h-3.5 w-3.5" /> Use My Current Location</>
          )}
        </Button>

        {/* Location summary */}
        {validLat && validLng && (
          <div className="rounded-lg bg-white/5 px-2.5 py-1.5 text-[10px] text-muted-foreground">
            <p className="flex items-center gap-1"><MapPin className="h-3 w-3 text-violet-500" /> {latNum.toFixed(4)}, {lngNum.toFixed(4)}</p>
            <p className="mt-0.5">Radius: {radiusNum}m · Guards within {radiusNum}m can verify</p>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Checkpoint Form Footer (validation-aware submit button) ───────────────
function CheckpointFormFooter({ vals, onCancel, onSubmit, submitLabel, isLoading }: {
  vals: { code: string; name: string; lat: string; lng: string; radiusM: string }
  onCancel: () => void
  onSubmit: () => void
  submitLabel: string
  isLoading: boolean
}) {
  const latNum = parseFloat(vals.lat)
  const lngNum = parseFloat(vals.lng)
  const radiusNum = parseInt(vals.radiusM)
  const validLat = !isNaN(latNum) && latNum >= -90 && latNum <= 90
  const validLng = !isNaN(lngNum) && lngNum >= -180 && lngNum <= 180
  const validRadius = !isNaN(radiusNum) && radiusNum > 0
  const canSave = vals.code && vals.name && validLat && validLng && validRadius

  return (
    <DialogFooter>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button onClick={onSubmit} disabled={!canSave || isLoading} className="bg-violet-600 hover:bg-violet-700">
        {isLoading ? 'Saving...' : submitLabel}
      </Button>
    </DialogFooter>
  )
}

// ─── Summary Tile (status bar) ──────────────────────────────────────────────
function SummaryTile({ label, value, icon: Icon, tone }: {
  label: string
  value: number | string
  icon: React.ComponentType<{ className?: string }>
  tone: 'violet' | 'emerald' | 'amber' | 'slate'
}) {
  const toneMap = {
    violet: 'text-violet-600 dark:text-violet-400 bg-violet-500/10 ring-violet-500/20',
    emerald: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 ring-emerald-500/20',
    amber: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 ring-amber-500/20',
    slate: 'text-slate-600 dark:text-slate-400 bg-slate-500/10 ring-slate-500/20',
  }
  return (
    <div className={cn('flex items-center gap-2.5 rounded-lg px-3 py-2 ring-1', toneMap[tone])}>
      <Icon className="h-4 w-4 shrink-0" />
      <div className="min-w-0">
        <p className="text-[9px] uppercase tracking-wider opacity-70">{label}</p>
        <p className="text-sm font-bold">{value}</p>
      </div>
    </div>
  )
}

function InfoTile({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 glass rounded-lg border border-white/10 bg-white/5 px-3 py-2.5">
      <Icon className="h-4 w-4 text-violet-600 dark:text-violet-400" />
      <div>
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
        <p className="text-sm font-semibold text-foreground">{value}</p>
      </div>
    </div>
  )
}

function CheckpointRow({ cp, index, isLast, isAdmin, onEdit, onDelete }: {
  cp: Checkpoint
  index: number
  isLast: boolean
  isAdmin: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  const [qrDialogOpen, setQrDialogOpen] = React.useState(false)
  const [qrToken, setQrToken] = React.useState<string | null>(null)
  const [generating, setGenerating] = React.useState(false)

  const generateQr = async () => {
    setGenerating(true)
    try {
      const { token } = await api.generateToken(cp.id)
      setQrToken(token.token)
      setQrDialogOpen(true)
      toast.success('QR code generated')
    } catch (e: any) {
      toast.error(e.message || 'Failed to generate QR code')
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="flex items-center gap-3">
      <div className="flex flex-col items-center">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-500 text-xs font-bold text-white">{cp.sequence}</div>
        {!isLast && <div className="my-0.5 h-4 w-px bg-white/10" />}
      </div>
      <div className="group flex flex-1 items-center justify-between gap-3 rounded-lg glass border border-white/10 bg-white/5 p-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono text-[10px]">{cp.code}</Badge>
            <p className="truncate text-sm font-medium text-foreground">{cp.name}</p>
          </div>
        </div>
        {isAdmin && (
          <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
            <button onClick={generateQr} disabled={generating} title="Generate QR Code" className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/70 hover:bg-slate-100 hover:text-violet-600 dark:hover:bg-slate-800">
              {generating ? <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-violet-500" /> : <QrCode className="h-3.5 w-3.5" />}
            </button>
            <button onClick={onEdit} className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/70 hover:bg-slate-100 hover:text-violet-600 dark:hover:bg-slate-800">
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button onClick={onDelete} className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/70 hover:bg-rose-500/10 hover:text-rose-500">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* QR Code Dialog */}
      <Dialog open={qrDialogOpen} onOpenChange={setQrDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-violet-500" />
              Checkpoint QR Code
            </DialogTitle>
            <DialogDescription>
              {cp.code} · {cp.name} — Display this QR code for the guard to scan
            </DialogDescription>
          </DialogHeader>
          {qrToken && (
            <div className="flex flex-col items-center gap-3 py-4">
              <div className="rounded-xl border border-white/10 bg-white p-4">
                <QRCodeSVG value={qrToken} size={200} level="M" />
              </div>
              <p className="text-xs text-muted-foreground">Token: {qrToken}</p>
              <p className="text-[10px] text-muted-foreground/50">
                Valid for 60 minutes. Scan with the PatrolTrack guard app to verify this checkpoint.
              </p>
              <Button onClick={() => setQrDialogOpen(false)} className="w-full bg-violet-600 hover:bg-violet-700">
                Close
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}