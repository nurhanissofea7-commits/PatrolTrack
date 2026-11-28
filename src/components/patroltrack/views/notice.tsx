'use client'
import * as React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type NoticeRecord, type NoticeRecipientRecord } from '@/lib/api'
import { SectionCard, EmptyState, LoadingState, StatCard } from '../shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Mail, Send, Upload, FileText, Trash2, Plus, Users, CheckCircle2, AlertTriangle,
  FileCheck, Building2, GraduationCap, Paperclip, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { safeFormat as format } from '@/lib/dates'
import type { SessionUser } from '@/lib/types'

export function NoticeView({ currentUser }: { currentUser: SessionUser }) {
  const qc = useQueryClient()

  // ─── Queries ────────────────────────────────────────────────────────────────
  const { data: noticesData, isLoading: noticesLoading } = useQuery({
    queryKey: ['notices'],
    queryFn: api.notices,
  })
  const notices = noticesData?.notices ?? []

  const { data: recipientsData } = useQuery({
    queryKey: ['notice-recipients'],
    queryFn: api.noticeRecipients,
  })
  const recipients = recipientsData?.recipients ?? []

  // ─── Compose form state ─────────────────────────────────────────────────────
  const [title, setTitle] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [file, setFile] = React.useState<File | null>(null)
  const [selectedRecipientIds, setSelectedRecipientIds] = React.useState<string[]>([])
  const [dragOver, setDragOver] = React.useState(false)

  // ─── Recipient dialog state ─────────────────────────────────────────────────
  const [showAddRecipient, setShowAddRecipient] = React.useState(false)

  // ─── Send notice mutation ───────────────────────────────────────────────────
  const sendMutation = useMutation({
    mutationFn: () => {
      if (!file) throw new Error('Please attach a document')
      return api.createNotice({
        title,
        description,
        document: file,
        recipientIds: selectedRecipientIds.length > 0 ? selectedRecipientIds : undefined,
      })
    },
    onSuccess: (data) => {
      const sentCount = data.sentTo.length
      const failedCount = data.failed.length
      if (failedCount > 0) {
        toast.warning(`Notice sent to ${sentCount} recipient${sentCount !== 1 ? 's' : ''}, but ${failedCount} failed`)
      } else {
        toast.success(`Notice sent successfully to ${sentCount} recipient${sentCount !== 1 ? 's' : ''}`)
      }
      setTitle('')
      setDescription('')
      setFile(null)
      setSelectedRecipientIds([])
      qc.invalidateQueries({ queryKey: ['notices'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // ─── File handlers ──────────────────────────────────────────────────────────
  const handleFileSelect = (selected: File | null) => {
    if (!selected) return
    const ext = selected.name.split('.').pop()?.toLowerCase()
    if (!ext || !['pdf', 'doc', 'docx'].includes(ext)) {
      toast.error('Only PDF, DOC, and DOCX files are allowed')
      return
    }
    if (selected.size > 10 * 1024 * 1024) {
      toast.error('File size exceeds 10 MB limit')
      return
    }
    setFile(selected)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const droppedFile = e.dataTransfer.files[0]
    handleFileSelect(droppedFile)
  }

  // ─── Recipient selection toggle ─────────────────────────────────────────────
  const toggleRecipient = (id: string) => {
    setSelectedRecipientIds((prev) =>
      prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]
    )
  }

  const toggleAllRecipients = () => {
    if (selectedRecipientIds.length === recipients.length) {
      setSelectedRecipientIds([])
    } else {
      setSelectedRecipientIds(recipients.map((r) => r.id))
    }
  }

  // ─── Delete recipient mutation ──────────────────────────────────────────────
  const deleteRecipientMutation = useMutation({
    mutationFn: (id: string) => api.deleteNoticeRecipient(id),
    onSuccess: () => {
      toast.success('Recipient removed')
      qc.invalidateQueries({ queryKey: ['notice-recipients'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  // ─── Stats ──────────────────────────────────────────────────────────────────
  const facultyHeads = recipients.filter((r) => r.role === 'FACULTY_HEAD')
  const departmentHeads = recipients.filter((r) => r.role === 'DEPARTMENT_HEAD')

  const canSubmit = title.trim() && description.trim() && file && !sendMutation.isPending

  return (
    <div className="space-y-4 p-4 sm:p-6">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold tracking-tight">Notice Management</h2>
        <p className="text-sm text-muted-foreground">Send official notices via email to faculty and department heads.</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Total Recipients" value={recipients.length} icon={Users} tone="slate" />
        <StatCard label="Faculty Heads" value={facultyHeads.length} icon={GraduationCap} tone="violet" />
        <StatCard label="Dept Heads" value={departmentHeads.length} icon={Building2} tone="sky" />
        <StatCard label="Notices Sent" value={notices.length} icon={Send} tone="emerald" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* ─── Compose Notice Form (left, 2 cols) ──────────────────────────────── */}
        <div className="lg:col-span-2">
          <SectionCard title="Compose Notice" description="Fill in the details and attach a document to send">
            <div className="space-y-4">
              {/* Title */}
              <div className="space-y-1.5">
                <Label>Notice Title <span className="text-rose-500">*</span></Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Updated Patrol Schedule for Semester 2"
                  className="glass"
                />
              </div>

              {/* Description */}
              <div className="space-y-1.5">
                <Label>Description <span className="text-rose-500">*</span></Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Write the notice content here..."
                  rows={6}
                  className="glass resize-none"
                />
              </div>

              {/* File upload */}
              <div className="space-y-1.5">
                <Label>Document Attachment <span className="text-rose-500">*</span></Label>
                <div
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  className={cn(
                    'glass relative flex min-h-[120px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-all',
                    dragOver ? 'border-violet-500 bg-violet-500/10' : 'border-white/10 hover:border-violet-500/40'
                  )}
                  onClick={() => document.getElementById('notice-file-input')?.click()}
                >
                  {file ? (
                    <div className="flex w-full items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-500/15">
                        <FileCheck className="h-5 w-5 text-violet-500" />
                      </div>
                      <div className="min-w-0 flex-1 text-left">
                        <p className="truncate text-sm font-medium text-foreground">{file.name}</p>
                        <p className="text-[11px] text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</p>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        onClick={(e) => { e.stopPropagation(); setFile(null) }}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <>
                      <Upload className="mb-2 h-8 w-8 text-muted-foreground/50" />
                      <p className="text-sm font-medium text-foreground">
                        Click to upload or drag &amp; drop
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        PDF, DOC, or DOCX only · Max 10 MB
                      </p>
                    </>
                  )}
                  <input
                    id="notice-file-input"
                    type="file"
                    accept=".pdf,.doc,.docx"
                    className="hidden"
                    onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
                  />
                </div>
              </div>

              {/* Recipient selection */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>Recipients <span className="text-muted-foreground/70">(leave empty to send to all)</span></Label>
                  {recipients.length > 0 && (
                    <Button variant="ghost" size="sm" onClick={toggleAllRecipients} className="text-xs">
                      {selectedRecipientIds.length === recipients.length ? 'Deselect all' : 'Select all'}
                    </Button>
                  )}
                </div>
                {recipients.length === 0 ? (
                  <div className="glass rounded-lg border border-white/10 bg-white/5 p-4 text-center">
                    <p className="text-sm text-muted-foreground">No recipients yet. Add faculty/department heads in the Recipients section →</p>
                  </div>
                ) : (
                  <ScrollArea className="h-[140px] rounded-lg border border-white/10 bg-white/5">
                    <div className="space-y-1 p-2">
                      {recipients.map((r) => (
                        <label
                          key={r.id}
                          className={cn(
                            'flex cursor-pointer items-center gap-2.5 rounded-lg p-2 transition-colors',
                            selectedRecipientIds.includes(r.id) ? 'bg-violet-500/10' : 'hover:bg-white/5'
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={selectedRecipientIds.includes(r.id)}
                            onChange={() => toggleRecipient(r.id)}
                            className="h-4 w-4 rounded border-white/20 accent-violet-500"
                          />
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5">
                            {r.role === 'FACULTY_HEAD' ? (
                              <GraduationCap className="h-4 w-4 text-violet-500" />
                            ) : (
                              <Building2 className="h-4 w-4 text-sky-500" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground">{r.name}</p>
                            <p className="truncate text-[11px] text-muted-foreground">{r.email}</p>
                          </div>
                          {r.department && (
                            <Badge variant="outline" className="shrink-0 text-[9px]">{r.department}</Badge>
                          )}
                        </label>
                      ))}
                    </div>
                  </ScrollArea>
                )}
              </div>

              {/* Submit button */}
              <div className="flex items-center justify-between gap-3 pt-2">
                <p className="text-[11px] text-muted-foreground">
                  {selectedRecipientIds.length > 0
                    ? `Sending to ${selectedRecipientIds.length} selected recipient${selectedRecipientIds.length !== 1 ? 's' : ''}`
                    : recipients.length > 0
                      ? `Sending to all ${recipients.length} recipient${recipients.length !== 1 ? 's' : ''}`
                      : 'No recipients available'}
                </p>
                <Button
                  onClick={() => sendMutation.mutate()}
                  disabled={!canSubmit}
                  className="bg-violet-600 hover:bg-violet-700"
                >
                  {sendMutation.isPending ? (
                    <>
                      <div className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                      Sending...
                    </>
                  ) : (
                    <>
                      <Send className="mr-1.5 h-4 w-4" /> Send Notice
                    </>
                  )}
                </Button>
              </div>
            </div>
          </SectionCard>
        </div>

        {/* ─── Recipients Management (right, 1 col) ────────────────────────────── */}
        <div className="space-y-4">
          <SectionCard
            title="Recipients"
            description={`${recipients.length} faculty & department heads`}
            action={
              <Button variant="outline" size="sm" onClick={() => setShowAddRecipient(true)}>
                <Plus className="mr-1 h-3.5 w-3.5" /> Add
              </Button>
            }
          >
            {recipients.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No recipients"
                description="Add faculty or department heads to send notices to."
              />
            ) : (
              <ScrollArea className="h-[400px] pr-3">
                <div className="space-y-2">
                  {recipients.map((r) => (
                    <RecipientRow
                      key={r.id}
                      recipient={r}
                      onDelete={() => deleteRecipientMutation.mutate(r.id)}
                    />
                  ))}
                </div>
              </ScrollArea>
            )}
          </SectionCard>
        </div>
      </div>

      {/* ─── Sent Notices History ─────────────────────────────────────────────── */}
      <SectionCard title="Sent Notices" description="History of notices you've sent">
        {noticesLoading ? (
          <LoadingState rows={4} />
        ) : notices.length === 0 ? (
          <EmptyState icon={Mail} title="No notices sent yet" description="Your sent notices will appear here." />
        ) : (
          <div className="space-y-2">
            {notices.map((n) => (
              <NoticeHistoryRow key={n.id} notice={n} />
            ))}
          </div>
        )}
      </SectionCard>

      {/* ─── Add Recipient Dialog ─────────────────────────────────────────────── */}
      {showAddRecipient && (
        <AddRecipientDialog
          open={showAddRecipient}
          onOpenChange={setShowAddRecipient}
        />
      )}
    </div>
  )
}

// ─── Recipient Row ────────────────────────────────────────────────────────────
function RecipientRow({ recipient, onDelete }: {
  recipient: NoticeRecipientRecord
  onDelete: () => void
}) {
  const [confirming, setConfirming] = React.useState(false)
  return (
    <div className="group glass flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/5 p-2.5">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5">
        {recipient.role === 'FACULTY_HEAD' ? (
          <GraduationCap className="h-4 w-4 text-violet-500" />
        ) : (
          <Building2 className="h-4 w-4 text-sky-500" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{recipient.name}</p>
        <p className="truncate text-[11px] text-muted-foreground">{recipient.email}</p>
      </div>
      <Badge variant="outline" className="shrink-0 text-[9px]">
        {recipient.role === 'FACULTY_HEAD' ? 'Faculty' : 'Dept'}
      </Badge>
      {confirming ? (
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="sm" className="h-7 px-2 text-rose-600" onClick={onDelete}>
            <CheckCircle2 className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => setConfirming(false)}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : (
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 text-muted-foreground hover:text-rose-500"
          onClick={() => setConfirming(true)}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  )
}

// ─── Notice History Row ───────────────────────────────────────────────────────
function NoticeHistoryRow({ notice }: { notice: NoticeRecord }) {
  const statusConfig = {
    SENT: { label: 'Sent', color: 'text-emerald-600 bg-emerald-500/15', icon: CheckCircle2 },
    PARTIAL: { label: 'Partial', color: 'text-amber-600 bg-amber-500/15', icon: AlertTriangle },
    FAILED: { label: 'Failed', color: 'text-rose-600 bg-rose-500/15', icon: AlertTriangle },
  }
  const cfg = statusConfig[notice.status as keyof typeof statusConfig] ?? statusConfig.SENT
  const StatusIcon = cfg.icon

  return (
    <div className="glass flex items-start gap-3 rounded-lg border border-white/10 bg-white/5 p-3">
      <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', cfg.color)}>
        <StatusIcon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-semibold text-foreground">{notice.title}</p>
          <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold', cfg.color)}>
            {cfg.label}
          </span>
        </div>
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{notice.description}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <Paperclip className="h-2.5 w-2.5" />
            <a href={notice.documentUrl} target="_blank" rel="noopener noreferrer" className="text-violet-600 hover:underline dark:text-violet-400">
              {notice.documentName}
            </a>
          </span>
          <span>· {notice.recipientCount} recipient{notice.recipientCount !== 1 ? 's' : ''}</span>
          <span>· {format(notice.createdAt, 'dd MMM yyyy, HH:mm')}</span>
        </div>
        {notice.errorMessage && (
          <p className="mt-1 text-[10px] text-rose-600 dark:text-rose-400">⚠ {notice.errorMessage}</p>
        )}
      </div>
    </div>
  )
}

// ─── Add Recipient Dialog ─────────────────────────────────────────────────────
function AddRecipientDialog({ open, onOpenChange }: {
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const qc = useQueryClient()
  const [form, setForm] = React.useState({
    name: '', email: '', role: 'FACULTY_HEAD', department: '',
  })

  const mutation = useMutation({
    mutationFn: () => api.createNoticeRecipient({
      name: form.name,
      email: form.email,
      role: form.role,
      department: form.department || undefined,
    }),
    onSuccess: () => {
      toast.success('Recipient added')
      qc.invalidateQueries({ queryKey: ['notice-recipients'] })
      onOpenChange(false)
      setForm({ name: '', email: '', role: 'FACULTY_HEAD', department: '' })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-violet-500" /> Add Recipient
          </DialogTitle>
          <DialogDescription>Add a faculty head or department head to the notice mailing list.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Full Name <span className="text-rose-500">*</span></Label>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Dr. Ahmad Rahman"
              className="glass"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Email Address <span className="text-rose-500">*</span></Label>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="e.g. head@faculty.edu"
              className="glass"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Role <span className="text-rose-500">*</span></Label>
            <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}>
              <SelectTrigger className="glass"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="FACULTY_HEAD">Faculty Head</SelectItem>
                <SelectItem value="DEPARTMENT_HEAD">Department Head</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Department / Faculty (optional)</Label>
            <Input
              value={form.department}
              onChange={(e) => setForm({ ...form, department: e.target.value })}
              placeholder="e.g. Faculty of Engineering"
              className="glass"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending || !form.name || !form.email}
            className="bg-violet-600 hover:bg-violet-700"
          >
            {mutation.isPending ? 'Adding...' : 'Add Recipient'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}