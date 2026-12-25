'use client'
import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard, EmptyState, LoadingState } from '../shared'
import { GuardAvatar } from '../guard-avatar'
import { StatusBadge } from '../status-badges'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import { FileText, CheckCircle2, AlertTriangle, XCircle, Clock, Printer, Download } from 'lucide-react'
import { safeFormat as format } from '@/lib/dates'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'
import type { PatrolSession } from '@/lib/types'
import jsPDF from 'jspdf'
import html2canvas from 'html2canvas-pro'
import { toast } from 'sonner'

const STATUS_TABS = ['ALL', 'COMPLETED', 'COMPLETED_WITH_ISSUES', 'INCOMPLETE'] as const

export function ReportsView() {
  const [tab, setTab] = React.useState<typeof STATUS_TABS[number]>('ALL')
  const [selectedId, setSelectedId] = React.useState<string | null>(null)

  const autoRefresh = useAutoRefresh('reports', 30000, ['reports'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false

  const { data: completedData } = useQuery({ queryKey: ['reports', 'COMPLETED'], queryFn: () => api.patrols(undefined, 'COMPLETED'), refetchInterval: refreshInterval })
  const { data: issuesData } = useQuery({ queryKey: ['reports', 'COMPLETED_WITH_ISSUES'], queryFn: () => api.patrols(undefined, 'COMPLETED_WITH_ISSUES'), refetchInterval: refreshInterval })
  const { data: incompleteData } = useQuery({ queryKey: ['reports', 'INCOMPLETE'], queryFn: () => api.patrols(undefined, 'INCOMPLETE'), refetchInterval: refreshInterval })

  const { data: specificData, isLoading } = useQuery({
    queryKey: ['reports', tab],
    queryFn: () => api.patrols(undefined, tab),
    enabled: tab !== 'ALL',
    refetchInterval: refreshInterval,
  })

  const sessions = tab === 'ALL'
    ? [
        ...(completedData?.sessions ?? []),
        ...(issuesData?.sessions ?? []),
        ...(incompleteData?.sessions ?? []),
      ].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    : (specificData?.sessions ?? [])

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Digital Patrol Reports</h2>
          <p className="text-sm text-muted-foreground">Auto-generated reports for completed patrols.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof STATUS_TABS[number])}>
            <TabsList>
              {STATUS_TABS.map((t) => (
                <TabsTrigger key={t} value={t} className="text-xs">{t === 'ALL' ? 'All' : t === 'COMPLETED_WITH_ISSUES' ? 'With Issues' : t.charAt(0) + t.slice(1).toLowerCase()}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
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
      </div>

      {isLoading ? (
        <LoadingState rows={4} />
      ) : sessions.length === 0 ? (
        <SectionCard><EmptyState icon={FileText} title="No reports" description="Completed patrol reports will appear here." /></SectionCard>
      ) : (
        <div className="grid gap-3">
          {sessions.map((s) => <ReportCard key={s.id} session={s} onClick={() => setSelectedId(s.id)} />)}
        </div>
      )}

      {selectedId && <ReportDialog sessionId={selectedId} onClose={() => setSelectedId(null)} />}
    </div>
  )
}

function ReportCard({ session, onClick }: { session: PatrolSession; onClick: () => void }) {
  const statusColor = session.status === 'COMPLETED' ? 'violet' : session.status === 'COMPLETED_WITH_ISSUES' ? 'amber' : 'rose'
  return (
    <button onClick={onClick} className="flex items-center gap-4 glass rounded-xl border border-white/10 bg-white/5 p-4 text-left transition-all hover:border-violet-500/40 hover:shadow-md hover:shadow-violet-500/10">
      <GuardAvatar name={session.guardName} color={session.guardColor} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate font-semibold text-foreground">{session.routeName}</p>
          <Badge variant="outline" className={`text-[10px] border-${statusColor}-500/30 bg-${statusColor}-500/10 text-${statusColor}-700 dark:text-${statusColor}-300`}>
            {session.status.replace(/_/g, ' ')}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">{session.guardName} · {format(session.startedAt, 'dd MMM yyyy, HH:mm')}{session.durationMin && ` · ${formatDuration(session.durationMin)}`}</p>
        {session.report && <p className="mt-1 line-clamp-1 text-[11px] text-muted-foreground/70">{session.report}</p>}
      </div>
      <div className="hidden items-center gap-3 text-xs sm:flex">
        <span className="flex items-center gap-1 text-violet-600"><CheckCircle2 className="h-3.5 w-3.5" />{session.completedCount}</span>
        {session.missedCount > 0 && <span className="flex items-center gap-1 text-rose-600"><XCircle className="h-3.5 w-3.5" />{session.missedCount}</span>}
        {session.suspiciousFlags > 0 && <span className="flex items-center gap-1 text-amber-600"><AlertTriangle className="h-3.5 w-3.5" />{session.suspiciousFlags}</span>}
      </div>
    </button>
  )
}

function ReportDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['patrol', sessionId], queryFn: () => api.patrol(sessionId) })
  const session = data?.session

  const [pdfLoading, setPdfLoading] = React.useState(false)

  const handlePrint = () => {
    // Small delay to ensure the hidden print layout is rendered with data
    setTimeout(() => window.print(), 100)
  }

  const handleDownloadPDF = async () => {
    if (!session || pdfLoading) return
    setPdfLoading(true)

    try {
      // Find the print layout element (hidden on screen, need to temporarily show it for capture)
      const printEl = document.querySelector('.patrol-report-print-root') as HTMLElement
      if (!printEl) {
        toast.error('Report layout not found')
        setPdfLoading(false)
        return
      }

      // Temporarily make the element visible for html2canvas to capture it
      // Position it off-screen so the user doesn't see it
      const originalDisplay = printEl.style.display
      printEl.style.position = 'absolute'
      printEl.style.left = '-9999px'
      printEl.style.top = '0'
      printEl.style.display = 'block'
      printEl.style.width = '794px' // A4 width at 96 DPI (~210mm)

      // Wait a moment for the browser to render
      await new Promise((r) => setTimeout(r, 200))

      // Capture the print layout as a canvas image
      const canvas = await html2canvas(printEl, {
        scale: 2, // 2x for better quality
        useCORS: true,
        backgroundColor: '#ffffff',
        windowWidth: printEl.scrollWidth,
        windowHeight: printEl.scrollHeight,
      })

      // Restore original styles
      printEl.style.display = originalDisplay
      printEl.style.position = ''
      printEl.style.left = ''
      printEl.style.top = ''
      printEl.style.width = ''

      // Create A4 PDF from the canvas
      const pdf = new jsPDF('p', 'mm', 'a4') // portrait, millimeters, A4
      const pdfWidth = 210 // A4 width in mm
      const pdfHeight = 297 // A4 height in mm
      const margin = 10 // 10mm margin
      const contentWidth = pdfWidth - margin * 2
      const contentHeight = (canvas.height * contentWidth) / canvas.width

      // If content fits on one page, add it directly
      if (contentHeight <= pdfHeight - margin * 2) {
        const imgData = canvas.toDataURL('image/png')
        pdf.addImage(imgData, 'PNG', margin, margin, contentWidth, contentHeight)
      } else {
        // Content spans multiple pages — slice the canvas
        let heightLeft = contentHeight
        let position = margin
        const pageContentHeight = pdfHeight - margin * 2
        const canvasPageHeight = (canvas.width * pageContentHeight) / contentWidth

        let page = 0
        while (heightLeft > 0) {
          // Create a slice of the canvas for this page
          const pageCanvas = document.createElement('canvas')
          pageCanvas.width = canvas.width
          pageCanvas.height = Math.min(canvasPageHeight, canvas.height - page * canvasPageHeight)
          const ctx = pageCanvas.getContext('2d')
          if (!ctx) break

          // Fill white background
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height)

          // Draw the slice from the main canvas
          ctx.drawImage(
            canvas,
            0, page * canvasPageHeight, // source x, y
            canvas.width, pageCanvas.height, // source width, height
            0, 0, // dest x, y
            canvas.width, pageCanvas.height // dest width, height
          )

          const imgData = pageCanvas.toDataURL('image/png')
          if (page > 0) pdf.addPage()
          pdf.addImage(imgData, 'PNG', margin, margin, contentWidth, (pageCanvas.height * contentWidth) / canvas.width)

          heightLeft -= pageContentHeight
          page++
        }
      }

      // Generate meaningful filename
      const guardName = session.guardName?.replace(/[^a-zA-Z0-9]/g, '_') ?? 'Unknown'
      const dateStr = format(session.startedAt, 'yyyy-MM-dd')
      const filename = `PatrolTrack_Report_${guardName}_${dateStr}.pdf`

      // Directly download the PDF
      pdf.save(filename)
    } catch (err: any) {
      console.error('[PDF download error]', err)
      toast.error(`Failed to generate PDF: ${err?.message ?? 'Unknown error'}`)
    } finally {
      setPdfLoading(false)
    }
  }

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-3xl max-h-[88vh] overflow-hidden p-0 gap-0 flex flex-col" showCloseButton={false}>
          {/* Sticky header */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-5 py-3 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/90">
            <div className="min-w-0">
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-white">Digital Patrol Report</DialogTitle>
              <DialogDescription className="text-xs">{session ? `${session.routeName} · ${session.guardName}` : 'Loading...'}</DialogDescription>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" size="sm" onClick={handlePrint} disabled={!session}>
                <Printer className="mr-1.5 h-3.5 w-3.5" />Print
              </Button>
              <Button variant="outline" size="sm" onClick={handleDownloadPDF} disabled={!session || pdfLoading}>
                {pdfLoading ? (
                  <><div className="mr-1.5 h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-violet-500" />Generating...</>
                ) : (
                  <><Download className="mr-1.5 h-3.5 w-3.5" />PDF</>
                )}
              </Button>
              <Button variant="ghost" size="sm" onClick={onClose} className="px-2">
                <span className="text-lg leading-none">&times;</span>
              </Button>
            </div>
          </div>

          {/* Single scrollable body */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="space-y-4 px-5 pt-4 pb-8">
              {isLoading || !session ? (
                <LoadingState rows={4} />
              ) : (
                <>
                  {/* Report header */}
                  <div className="glass rounded-xl border border-white/10 bg-white/5 p-4">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <Field label="Guard" value={session.guardName} />
                      <Field label="Route" value={session.routeName} />
                      <Field label="Date" value={format(session.startedAt, 'dd MMM yyyy')} />
                      <Field label="Duration" value={session.durationMin ? formatDuration(session.durationMin) : '—'} />
                      <Field label="Started" value={format(session.startedAt, 'HH:mm:ss')} />
                      <Field label="Ended" value={session.endedAt ? format(session.endedAt, 'HH:mm:ss') : '—'} />
                      <Field label="Checkpoints" value={`${Math.min(session.completedCount, session.totalCheckpoints)}/${session.totalCheckpoints}`} />
                      <Field label="Status" value={session.status.replace(/_/g, ' ')} />
                    </div>
                  </div>

                  {/* Summary stats */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <SummaryBox label="Completed" value={Math.min(session.completedCount, session.totalCheckpoints)} tone="violet" icon={CheckCircle2} />
                    <SummaryBox label="Missed" value={session.missedCount} tone="rose" icon={XCircle} />
                    <SummaryBox label="Late" value={session.lateCount} tone="amber" icon={Clock} />
                    <SummaryBox label="Flagged" value={session.suspiciousFlags} tone="rose" icon={AlertTriangle} />
                  </div>

                  {/* Report body */}
                  {session.report && (
                    <div className="rounded-lg border border-violet-500/20 bg-violet-500/5 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-violet-700 dark:text-violet-400">Report Summary</p>
                      <p className="mt-1.5 text-sm leading-relaxed text-foreground">{session.report}</p>
                    </div>
                  )}

                  {session.notes && (
                    <div>
                      <p className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground/70">Guard Notes</p>
                      <p className="glass rounded-lg border border-white/10 bg-white/5 p-3 text-sm text-foreground">{session.notes}</p>
                    </div>
                  )}

                  {/* Checkpoint verifications */}
                  <div>
                    <h4 className="mb-2 text-sm font-semibold text-foreground">Checkpoint Verifications</h4>
                    <div className="space-y-2">
                      {session.checkpoints?.map((c: any) => {
                        const v = c.verification
                        return (
                          <div key={c.id} className="glass rounded-lg border border-white/10 bg-white/5 p-3 text-sm" style={{ breakInside: 'avoid' }}>
                            <div className="flex items-start gap-3">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{c.sequence}</span>
                              <div className="min-w-0 flex-1">
                                <p className="font-medium text-foreground">{c.code} · {c.name}</p>
                                {v ? (
                                  <p className="mt-0.5 text-[11px] text-muted-foreground/70">
                                    {format(v.capturedAt, 'dd MMM, HH:mm:ss')} ·&nbsp;
                                    {v.distanceToCheckpoint >= 0 ? `${Math.round(v.distanceToCheckpoint)}m` : 'no GPS'} ·&nbsp;
                                    {v.timingStatus.replace(/_/g, ' ')} ·&nbsp;
                                    {' '}<span className={`${v.status === 'VERIFIED' ? 'text-violet-600' : v.status === 'FLAGGED' ? 'text-amber-600' : 'text-rose-600'}`}>{v.status}</span>
                                  </p>
                                ) : (
                                  <p className="mt-0.5 text-[11px] text-muted-foreground/70">Not verified</p>
                                )}
                              </div>
                              {v?.photoUrl && <img src={v.photoUrl} alt={c.code} className="h-12 w-16 shrink-0 rounded object-cover" />}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  {/* Incidents */}
                  {session.incidents && session.incidents.length > 0 && (
                    <div className="mt-4">
                      <h4 className="mb-2 text-sm font-semibold text-foreground">Incidents Reported</h4>
                      <div className="space-y-2">
                        {session.incidents.map((i) => (
                          <div key={i.id} className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-3" style={{ breakInside: 'avoid' }}>
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-medium text-foreground">{i.type.replace(/_/g, ' ')} · {i.severity}</p>
                              <Badge variant="outline" className="shrink-0 text-[10px]">{i.status}</Badge>
                            </div>
                            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{i.description}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── Dedicated Print Layout (hidden on screen, visible only when printing) ─── */}
      {session && <PrintPatrolReport session={session} />}
    </>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// PRINT PATROL REPORT — Dedicated A4 print layout (white background, professional)
// This component is hidden on screen (display: none) and only rendered for printing.
// The @media print CSS in globals.css hides everything else and shows only this.
// ═══════════════════════════════════════════════════════════════════════════
function PrintPatrolReport({ session }: { session: any }) {
  const cappedCompleted = Math.min(session.completedCount, session.totalCheckpoints)
  const completionRate = session.totalCheckpoints > 0 ? Math.min(Math.round((cappedCompleted / session.totalCheckpoints) * 100), 100) : 0
  const reportRef = `PTR-${session.id.slice(-8).toUpperCase()}`
  const generatedAt = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur' })

  // Calculate duration if not provided
  const duration = session.durationMin ? formatDuration(session.durationMin) :
    session.endedAt ? formatDuration(Math.round((new Date(session.endedAt).getTime() - new Date(session.startedAt).getTime()) / 60000)) : 'In Progress'

  const hasIncidents = session.incidents && session.incidents.length > 0

  return (
    <div className="patrol-report-print-root hidden print:block" style={{ fontFamily: 'Arial, Helvetica, sans-serif', color: '#1e293b', background: '#ffffff', padding: '20px', maxWidth: '210mm', margin: '0 auto' }}>
      {/* ─── A. Report Header ─── */}
      <div style={{ borderBottom: '2px solid #7C3AED', paddingBottom: '12px', marginBottom: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <svg width="28" height="28" viewBox="0 0 32 32">
              <rect width="32" height="32" rx="6" fill="#7C3AED"/>
              <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1 7-2.5C14.5 4 17 5 19 5a1 1 0 0 1 1 1z" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" transform="translate(4 4)"/>
            </svg>
            <div>
              <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#1e293b' }}>PatrolTrack</div>
              <div style={{ fontSize: '9px', color: '#64748b' }}>Security Operations System</div>
            </div>
          </div>
          <div style={{ textAlign: 'right', fontSize: '9px', color: '#64748b' }}>
            <div>Report Ref: <strong style={{ color: '#1e293b' }}>{reportRef}</strong></div>
            <div>Generated: {generatedAt}</div>
          </div>
        </div>
        <h1 style={{ textAlign: 'center', fontSize: '18px', fontWeight: 'bold', marginTop: '10px', color: '#1e293b', letterSpacing: '1px' }}>DIGITAL PATROL REPORT</h1>
        <p style={{ textAlign: 'center', fontSize: '10px', color: '#64748b' }}>Security Operations — Official Patrol Record</p>
      </div>

      {/* ─── B. Patrol Information ─── */}
      <table style={{ width: '100%', fontSize: '10px', marginBottom: '14px', borderCollapse: 'collapse' }}>
        <tbody>
          <tr>
            <td style={{ padding: '3px 8px 3px 0', fontWeight: 'bold', color: '#64748b', width: '18%' }}>Guard Name</td>
            <td style={{ padding: '3px 8px 3px 0', width: '32%' }}>{session.guardName}</td>
            <td style={{ padding: '3px 8px 3px 0', fontWeight: 'bold', color: '#64748b', width: '18%' }}>Route</td>
            <td style={{ padding: '3px 8px 3px 0', width: '32%' }}>{session.routeName}</td>
          </tr>
          <tr>
            <td style={{ padding: '3px 8px 3px 0', fontWeight: 'bold', color: '#64748b' }}>Patrol Date</td>
            <td style={{ padding: '3px 8px 3px 0' }}>{format(session.startedAt, 'dd MMM yyyy')}</td>
            <td style={{ padding: '3px 8px 3px 0', fontWeight: 'bold', color: '#64748b' }}>Duration</td>
            <td style={{ padding: '3px 8px 3px 0' }}>{duration}</td>
          </tr>
          <tr>
            <td style={{ padding: '3px 8px 3px 0', fontWeight: 'bold', color: '#64748b' }}>Start Time</td>
            <td style={{ padding: '3px 8px 3px 0' }}>{format(session.startedAt, 'HH:mm:ss')}</td>
            <td style={{ padding: '3px 8px 3px 0', fontWeight: 'bold', color: '#64748b' }}>End Time</td>
            <td style={{ padding: '3px 8px 3px 0' }}>{session.endedAt ? format(session.endedAt, 'HH:mm:ss') : '—'}</td>
          </tr>
          <tr>
            <td style={{ padding: '3px 8px 3px 0', fontWeight: 'bold', color: '#64748b' }}>Patrol Status</td>
            <td style={{ padding: '3px 8px 3px 0' }}>
              <span style={{
                padding: '1px 6px',
                borderRadius: '3px',
                fontSize: '9px',
                fontWeight: 'bold',
                background: session.status === 'COMPLETED' ? '#dcfce7' : session.status === 'COMPLETED_WITH_ISSUES' ? '#fef3c7' : '#fee2e2',
                color: session.status === 'COMPLETED' ? '#166534' : session.status === 'COMPLETED_WITH_ISSUES' ? '#92400e' : '#991b1b',
              }}>{session.status.replace(/_/g, ' ')}</span>
            </td>
            <td style={{ padding: '3px 8px 3px 0', fontWeight: 'bold', color: '#64748b' }}>Schedule</td>
            <td style={{ padding: '3px 8px 3px 0' }}>{session.scheduleName ?? '—'}</td>
          </tr>
        </tbody>
      </table>

      {/* ─── C. Patrol Performance Summary ─── */}
      <div style={{ marginBottom: '14px' }}>
        <div style={{ fontSize: '11px', fontWeight: 'bold', borderBottom: '1px solid #cbd5e1', paddingBottom: '3px', marginBottom: '6px', color: '#1e293b' }}>Patrol Performance Summary</div>
        <table style={{ width: '100%', fontSize: '10px', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#f1f5f9' }}>
              <th style={{ padding: '4px 6px', textAlign: 'center', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>Total Checkpoints</th>
              <th style={{ padding: '4px 6px', textAlign: 'center', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>Completed</th>
              <th style={{ padding: '4px 6px', textAlign: 'center', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>Missed</th>
              <th style={{ padding: '4px 6px', textAlign: 'center', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>Late</th>
              <th style={{ padding: '4px 6px', textAlign: 'center', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>Flagged</th>
              <th style={{ padding: '4px 6px', textAlign: 'center', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>Completion %</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>{session.totalCheckpoints}</td>
              <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #cbd5e1', color: '#166534', fontWeight: 'bold' }}>{cappedCompleted}</td>
              <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #cbd5e1', color: '#991b1b', fontWeight: 'bold' }}>{session.missedCount}</td>
              <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #cbd5e1', color: '#92400e', fontWeight: 'bold' }}>{session.lateCount}</td>
              <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #cbd5e1', color: '#7C3AED', fontWeight: 'bold' }}>{session.suspiciousFlags}</td>
              <td style={{ padding: '5px 6px', textAlign: 'center', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>{completionRate}%</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* ─── D. Patrol Summary ─── */}
      <div style={{ marginBottom: '14px', padding: '8px 10px', background: '#f8fafc', borderRadius: '4px', border: '1px solid #e2e8f0' }}>
        <div style={{ fontSize: '9px', fontWeight: 'bold', textTransform: 'uppercase', color: '#64748b', marginBottom: '3px' }}>Patrol Summary</div>
        <p style={{ fontSize: '10px', lineHeight: '1.5', color: '#334155' }}>
          The patrol was {session.status === 'COMPLETED' ? 'completed' : session.status === 'COMPLETED_WITH_ISSUES' ? 'completed with issues' : 'conducted'} by <strong>{session.guardName}</strong> along <strong>{session.routeName}</strong> on {format(session.startedAt, 'dd MMM yyyy')}.
          A total of <strong>{cappedCompleted}</strong> checkpoints were completed out of <strong>{session.totalCheckpoints}</strong>.
          {session.lateCount > 0 && <> There were <strong>{session.lateCount}</strong> late checkpoint{session.lateCount > 1 ? 's' : ''}.</>}
          {session.missedCount > 0 && <> <strong>{session.missedCount}</strong> checkpoint{session.missedCount > 1 ? 's were' : ' was'} missed.</>}
          {session.suspiciousFlags > 0 && <> <strong>{session.suspiciousFlags}</strong> verification{session.suspiciousFlags > 1 ? 's were' : ' was'} flagged for review.</>}
          {session.lateCount === 0 && session.missedCount === 0 && session.suspiciousFlags === 0 && ' All checkpoints were verified on time with no issues.'}
        </p>
      </div>

      {/* ─── E. Checkpoint Verification Records ─── */}
      <div style={{ marginBottom: '14px' }}>
        <div style={{ fontSize: '11px', fontWeight: 'bold', borderBottom: '1px solid #cbd5e1', paddingBottom: '3px', marginBottom: '6px', color: '#1e293b' }}>Checkpoint Verification Records</div>
        <table style={{ width: '100%', fontSize: '9px', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#f1f5f9' }}>
              <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '4%' }}>No.</th>
              <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '10%' }}>Checkpoint ID</th>
              <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '20%' }}>Checkpoint Name</th>
              <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '14%' }}>Verification Time</th>
              <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '10%' }}>Timing</th>
              <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '10%' }}>Status</th>
              <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '16%' }}>GPS Verification</th>
              <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '16%' }}>Notes</th>
            </tr>
          </thead>
          <tbody>
            {session.checkpoints?.map((c: any) => {
              const v = c.verification
              const statusColor = v?.status === 'VERIFIED' ? '#166534' : v?.status === 'FLAGGED' ? '#92400e' : v?.status === 'MISSED' || v?.status === 'REJECTED' ? '#991b1b' : '#64748b'
              return (
                <tr key={c.id} style={{ breakInside: 'avoid' }}>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1', textAlign: 'center' }}>{c.sequence}</td>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontFamily: 'monospace', fontWeight: 'bold' }}>{c.code}</td>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1' }}>{c.name}</td>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1' }}>{v ? format(v.capturedAt, 'dd MMM, HH:mm:ss') : '—'}</td>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1', textAlign: 'center' }}>{v ? v.timingStatus.replace(/_/g, ' ') : '—'}</td>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1', textAlign: 'center', fontWeight: 'bold', color: statusColor }}>{v ? v.status : 'PENDING'}</td>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontSize: '8px' }}>
                    {v && v.distanceToCheckpoint >= 0 ? (
                      <>
                        {v.lat?.toFixed(5)}, {v.lng?.toFixed(5)}<br/>
                        Dist: {Math.round(v.distanceToCheckpoint)}m · ±{v.gpsAccuracy?.toFixed(1)}m
                        {v.withinGeofence === false && <span style={{ color: '#991b1b' }}> · OUTSIDE</span>}
                      </>
                    ) : 'No GPS data'}
                  </td>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontSize: '8px' }}>{v?.notes ?? '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* ─── F. Checkpoint Evidence Photos ─── */}
      {session.checkpoints?.some((c: any) => c.verification?.photoUrl) && (
        <div style={{ marginBottom: '14px', breakInside: 'avoid' }}>
          <div style={{ fontSize: '11px', fontWeight: 'bold', borderBottom: '1px solid #cbd5e1', paddingBottom: '3px', marginBottom: '6px', color: '#1e293b' }}>Checkpoint Evidence Photos</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {session.checkpoints?.filter((c: any) => c.verification?.photoUrl).map((c: any) => (
              <div key={c.id} style={{ breakInside: 'avoid', textAlign: 'center' }}>
                <img src={c.verification.photoUrl} alt={c.code} style={{ width: '100px', height: '75px', objectFit: 'cover', border: '1px solid #cbd5e1', borderRadius: '3px' }} />
                <div style={{ fontSize: '8px', color: '#64748b', marginTop: '2px' }}>
                  {c.code} · {format(c.verification.capturedAt, 'HH:mm:ss')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ─── G. Incident Reports ─── */}
      <div style={{ marginBottom: '14px' }}>
        <div style={{ fontSize: '11px', fontWeight: 'bold', borderBottom: '1px solid #cbd5e1', paddingBottom: '3px', marginBottom: '6px', color: '#1e293b' }}>Incident Reports</div>
        {hasIncidents ? (
          <table style={{ width: '100%', fontSize: '9px', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#fef2f2' }}>
                <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '14%' }}>Type</th>
                <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '10%' }}>Severity</th>
                <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '10%' }}>Status</th>
                <th style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '66%' }}>Description</th>
              </tr>
            </thead>
            <tbody>
              {session.incidents.map((inc: any) => (
                <tr key={inc.id} style={{ breakInside: 'avoid' }}>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>{inc.type.replace(/_/g, ' ')}</td>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1', textAlign: 'center' }}>
                    <span style={{ fontWeight: 'bold', color: inc.severity === 'CRITICAL' ? '#991b1b' : inc.severity === 'HIGH' ? '#dc2626' : inc.severity === 'MEDIUM' ? '#92400e' : '#64748b' }}>{inc.severity}</span>
                  </td>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1', textAlign: 'center' }}>{inc.status}</td>
                  <td style={{ padding: '3px 4px', border: '1px solid #cbd5e1' }}>{inc.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p style={{ fontSize: '10px', color: '#64748b', fontStyle: 'italic', padding: '4px 0' }}>No incidents were reported during this patrol.</p>
        )}
      </div>

      {/* ─── H. Report Footer ─── */}
      <div style={{ borderTop: '1px solid #cbd5e1', paddingTop: '6px', marginTop: '10px', fontSize: '8px', color: '#94a3b8', textAlign: 'center' }}>
        <div>PatrolTrack Security Operations System · Official Patrol Record</div>
        <div>Report Reference: {reportRef} · Generated: {generatedAt}</div>
        <div>This document was automatically generated from verified patrol data.</div>
      </div>
    </div>
  )
}

// Format minutes into human-readable duration (e.g. "6 hr 47 min", "45 min", "2 hr")
function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
      <p className="text-sm font-medium text-foreground">{value}</p>
    </div>
  )
}

function SummaryBox({ label, value, tone, icon: Icon }: { label: string; value: number; tone: string; icon: React.ComponentType<{ className?: string }> }) {
  const toneClass = tone === 'violet' ? 'text-violet-600 dark:text-violet-400' : tone === 'amber' ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'
  return (
    <div className="glass rounded-lg border border-white/10 bg-white/5 p-3">
      <div className="flex items-center justify-between">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">{label}</p>
        <Icon className={`h-4 w-4 ${toneClass}`} />
      </div>
      <p className={`mt-0.5 text-xl font-bold ${toneClass}`}>{value}</p>
    </div>
  )
}