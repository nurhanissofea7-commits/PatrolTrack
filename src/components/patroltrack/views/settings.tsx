'use client'
import * as React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard, LoadingState } from '../shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Settings, Shield, Radio, Building2, Clock, Megaphone, Save, Plus, Pencil, Trash2, Check, X, CalendarClock } from 'lucide-react'
import { toast } from 'sonner'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import type { SessionUser } from '@/lib/types'

export function SettingsView({ user }: { user: SessionUser }) {
  const qc = useQueryClient()

  // Auto-refresh: 30 second default, invalidates settings + announcements
  const autoRefresh = useAutoRefresh('settings', 30000, ['settings', 'announcements'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false

  const { data, isLoading } = useQuery({ queryKey: ['settings'], queryFn: api.settings, refetchInterval: refreshInterval })
  const settings = data?.settings ?? {}

  const { data: annData } = useQuery({ queryKey: ['announcements'], queryFn: api.announcements, refetchInterval: refreshInterval })
  const announcements = annData?.announcements ?? []

  const [form, setForm] = React.useState<Record<string, string>>({})
  React.useEffect(() => { if (data) setForm(data.settings) }, [data])

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, string>) => api.updateSettings(body),
    onSuccess: () => {
      toast.success('Settings saved')
      qc.invalidateQueries({ queryKey: ['settings'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const [newAnn, setNewAnn] = React.useState({ title: '', body: '', audience: 'ALL' })
  const annMutation = useMutation({
    mutationFn: () => api.createAnnouncement(newAnn),
    onSuccess: () => {
      toast.success('Announcement posted')
      qc.invalidateQueries({ queryKey: ['announcements'] })
      setNewAnn({ title: '', body: '', audience: 'ALL' })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (isLoading) return <div className="p-6"><LoadingState rows={4} /></div>

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">System Settings</h2>
          <p className="text-sm text-muted-foreground">Configure patrol verification rules and organization details.</p>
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

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Verification rules */}
        <SectionCard title="Checkpoint Verification Rules" description="Anti-tampering and validation thresholds">
          <div className="space-y-4">
            {/* HIDDEN — Default Geofence Radius (uncomment to show)
            <SettingRow icon={Radio} label="Default Geofence Radius" hint="Meters allowed from checkpoint center">
              <Input type="number" value={form['checkpoint.radius.default'] ?? ''} onChange={(e) => setForm({ ...form, 'checkpoint.radius.default': e.target.value })} className="w-24" />
              <span className="text-xs text-muted-foreground/70">meters</span>
            </SettingRow>
            */}
            {/* HIDDEN — Auto-Flag Speed Threshold (uncomment to show)
            <SettingRow icon={Shield} label="Auto-Flag Speed Threshold" hint="Flag impossible travel above this speed">
              <Input type="number" value={form['patrol.autoFlag.speedKmh'] ?? ''} onChange={(e) => setForm({ ...form, 'patrol.autoFlag.speedKmh': e.target.value })} className="w-24" />
              <span className="text-xs text-muted-foreground/70">km/h</span>
            </SettingRow>
            */}
            <SettingRow icon={Shield} label="SOS Confirmation Required" hint="Require hold-to-confirm before SOS activation">
              <Switch checked={form['patrol.sos.requireConfirm'] === 'true'} onCheckedChange={(v) => setForm({ ...form, 'patrol.sos.requireConfirm': String(v) })} />
            </SettingRow>
            <SettingRow icon={Clock} label="Max Failed Logins" hint="Lock account after this many failed attempts">
              <Input type="number" value={form['auth.maxFailedLogins'] ?? ''} onChange={(e) => setForm({ ...form, 'auth.maxFailedLogins': e.target.value })} className="w-24" />
              <span className="text-xs text-muted-foreground/70">attempts</span>
            </SettingRow>
            <SettingRow icon={Clock} label="Attendance Grace Period" hint="Clock-ins within this window after shift start are On Time (late detection)">
              <Input type="number" value={form['attendance.graceMinutes'] ?? ''} onChange={(e) => setForm({ ...form, 'attendance.graceMinutes': e.target.value })} className="w-24" />
              <span className="text-xs text-muted-foreground/70">minutes</span>
            </SettingRow>
            <Button onClick={() => saveMutation.mutate(form)} disabled={saveMutation.isPending} className="bg-violet-600 hover:bg-violet-700">
              <Save className="mr-1.5 h-4 w-4" /> {saveMutation.isPending ? 'Saving...' : 'Save Settings'}
            </Button>
          </div>
        </SectionCard>

        {/* Organization */}
        <SectionCard title="Organization" description="Organizational details">
          <div className="space-y-4">
            <SettingRow icon={Building2} label="Organization Name">
              <Input value={form['org.name'] ?? ''} onChange={(e) => setForm({ ...form, 'org.name': e.target.value })} className="w-56" />
            </SettingRow>
            <SettingRow icon={Clock} label="Timezone">
              <Input value={form['org.timezone'] ?? ''} onChange={(e) => setForm({ ...form, 'org.timezone': e.target.value })} className="w-56" />
            </SettingRow>
            <Button variant="outline" onClick={() => saveMutation.mutate(form)} disabled={saveMutation.isPending}>
              <Save className="mr-1.5 h-4 w-4" /> Save
            </Button>
          </div>
        </SectionCard>
      </div>

      {/* Schedule Names Management */}
      <SectionCard title="Schedule Names" description="Manage the predefined patrol schedule names available in the Create Schedule dialog">
        <ScheduleNamesManager />
      </SectionCard>

      {/* Announcements */}
      <SectionCard title="Announcements" description="Broadcast messages to guards and supervisors">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
            <div className="space-y-3">
              <Input placeholder="Announcement title" value={newAnn.title} onChange={(e) => setNewAnn({ ...newAnn, title: e.target.value })} />
              <Textarea placeholder="Message to broadcast..." value={newAnn.body} onChange={(e) => setNewAnn({ ...newAnn, body: e.target.value })} rows={2} />
            </div>
            <div className="flex flex-col gap-2">
              <Label className="text-xs">Audience</Label>
              <select value={newAnn.audience} onChange={(e) => setNewAnn({ ...newAnn, audience: e.target.value })} className="glass h-9 rounded-md border border-white/10 bg-white/5 px-2 text-sm">
                <option value="ALL">All staff</option>
                <option value="GUARD">Guards</option>
                <option value="SUPERVISOR">Supervisors</option>
                <option value="ADMIN">Admins</option>
              </select>
              <Button onClick={() => annMutation.mutate()} disabled={!newAnn.title || !newAnn.body || annMutation.isPending} className="bg-violet-600 hover:bg-violet-700">
                <Megaphone className="mr-1.5 h-4 w-4" /> Post
              </Button>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {announcements.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground/70">No announcements yet.</p>
            ) : announcements.map((a) => (
              <Card key={a.id} className="border-slate-200/70 dark:border-slate-800">
                <CardContent className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-foreground">{a.title}</p>
                    <Badge variant="outline" className="text-[10px]">{a.audience}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{a.body}</p>
                  <p className="mt-1.5 text-[11px] text-muted-foreground/70">— {a.authorName}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </SectionCard>
    </div>
  )
}

function SettingRow({ icon: Icon, label, hint, children }: { icon: React.ComponentType<{ className?: string }>; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 glass rounded-lg border border-white/10 bg-white/5 p-3">
      <div className="flex items-start gap-3">
        <div className="glass flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5"><Icon className="h-4 w-4 text-muted-foreground" /></div>
        <div>
          <p className="text-sm font-medium text-foreground">{label}</p>
          {hint && <p className="text-[11px] text-muted-foreground/70">{hint}</p>}
        </div>
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  )
}

// ─── Schedule Names Manager ──────────────────────────────────────────────────
// Allows admins to add, rename, and remove predefined schedule names.
function ScheduleNamesManager() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({ queryKey: ['schedule-names'], queryFn: api.scheduleNames })
  const names = data?.names ?? []

  const [newName, setNewName] = React.useState('')
  const [editingIdx, setEditingIdx] = React.useState<number | null>(null)
  const [editValue, setEditValue] = React.useState('')

  const addMutation = useMutation({
    mutationFn: () => api.addScheduleName(newName),
    onSuccess: () => {
      toast.success('Schedule name added')
      qc.invalidateQueries({ queryKey: ['schedule-names'] })
      setNewName('')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const removeMutation = useMutation({
    mutationFn: (name: string) => api.removeScheduleName(name),
    onSuccess: () => {
      toast.success('Schedule name removed')
      qc.invalidateQueries({ queryKey: ['schedule-names'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const renameMutation = useMutation({
    mutationFn: () => api.renameScheduleName(names[editingIdx!], editValue),
    onSuccess: () => {
      toast.success('Schedule name renamed')
      qc.invalidateQueries({ queryKey: ['schedule-names'] })
      qc.invalidateQueries({ queryKey: ['schedules'] })
      setEditingIdx(null)
      setEditValue('')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const startEdit = (idx: number) => {
    setEditingIdx(idx)
    setEditValue(names[idx])
  }

  const cancelEdit = () => {
    setEditingIdx(null)
    setEditValue('')
  }

  if (isLoading) return <p className="text-xs text-muted-foreground/70">Loading schedule names...</p>

  return (
    <div className="space-y-3">
      {/* Add new name */}
      <div className="flex gap-2">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="e.g. Night Patrol – Building C"
          className="glass flex-1"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && newName.trim() && !addMutation.isPending) {
              addMutation.mutate()
            }
          }}
        />
        <Button
          onClick={() => addMutation.mutate()}
          disabled={!newName.trim() || addMutation.isPending}
          className="bg-violet-600 hover:bg-violet-700"
          size="sm"
        >
          <Plus className="mr-1 h-4 w-4" /> Add
        </Button>
      </div>

      {/* List of names */}
      <div className="space-y-1.5">
        {names.length === 0 && (
          <p className="text-xs text-muted-foreground/70 py-2 text-center">No schedule names configured.</p>
        )}
        {names.map((name, idx) => (
          <div
            key={name}
            className="group glass flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2"
          >
            <CalendarClock className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50" />
            {editingIdx === idx ? (
              // Edit mode
              <>
                <Input
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  className="glass flex-1 h-7 text-xs"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && editValue.trim() && !renameMutation.isPending) {
                      renameMutation.mutate()
                    } else if (e.key === 'Escape') {
                      cancelEdit()
                    }
                  }}
                />
                <Button variant="ghost" size="icon" className="h-7 w-7 text-emerald-500" onClick={() => renameMutation.mutate()} disabled={!editValue.trim() || renameMutation.isPending}>
                  <Check className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" onClick={cancelEdit}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </>
            ) : (
              // View mode
              <>
                <span className="flex-1 text-xs font-medium text-foreground truncate">{name}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 opacity-0 transition-opacity group-hover:opacity-100 text-muted-foreground hover:text-violet-500"
                  onClick={() => startEdit(idx)}
                  title="Rename"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 opacity-0 transition-opacity group-hover:opacity-100 text-muted-foreground hover:text-rose-500"
                  onClick={() => {
                    if (confirm(`Remove "${name}" from the schedule name list?\n\nExisting schedules with this name will keep their name — only the dropdown list is affected.`)) {
                      removeMutation.mutate(name)
                    }
                  }}
                  title="Remove"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </>
            )}
          </div>
        ))}
      </div>

      <p className="text-[10px] text-muted-foreground/50">
        {names.length} schedule name{names.length !== 1 ? 's' : ''} configured. These names appear in the Create Schedule dialog dropdown.
      </p>
    </div>
  )
}