'use client'
import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { SectionCard, LoadingState, StatCard } from '../shared'
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent, type ChartConfig } from '@/components/ui/chart'
import { Card, CardContent } from '@/components/ui/card'
import { BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, ResponsiveContainer } from 'recharts'
import { BarChart3, CheckCircle2, AlertTriangle, Clock, Gauge, TrendingUp, Activity } from 'lucide-react'
import { useAutoRefresh, RefreshControl } from '@/lib/use-auto-refresh'

export function AnalyticsView() {
  const autoRefresh = useAutoRefresh('analytics', 30000, ['analytics'])
  const refreshInterval = autoRefresh.isEnabled ? autoRefresh.intervalMs as number : false
  const { data, isLoading } = useQuery({ queryKey: ['analytics'], queryFn: api.analytics, refetchInterval: refreshInterval })

  if (isLoading || !data) {
    return <div className="p-6"><LoadingState rows={6} /></div>
  }

  const s = data.summary
  const dailyData = data.daily.map((d) => ({ date: d.date.slice(5), patrols: d.patrols, incidents: d.incidents }))
  const verData = [
    { name: 'Verified', value: data.verifications.verified, fill: 'var(--color-verified)' },
    { name: 'Flagged', value: data.verifications.flagged, fill: 'var(--color-flagged)' },
    { name: 'Missed', value: data.verifications.missed, fill: 'var(--color-missed)' },
    { name: 'Rejected', value: data.verifications.rejected, fill: 'var(--color-rejected)' },
  ]
  const incidentData = Object.entries(data.incidentTypes).map(([name, value]) => ({ name: name.replace(/_/g, ' '), value }))

  const dailyConfig: ChartConfig = {
    patrols: { label: 'Patrols', color: '#8b5cf6' },
    incidents: { label: 'Incidents', color: '#f43f5e' },
  }
  const verConfig: ChartConfig = {
    verified: { label: 'Verified', color: '#8b5cf6' },
    flagged: { label: 'Flagged', color: '#f59e0b' },
    missed: { label: 'Missed', color: '#a1a1aa' },
    rejected: { label: 'Rejected', color: '#ef4444' },
  }
  const incidentColors = ['#ef4444', '#f59e0b', '#0ea5e9', '#8b5cf6', '#8b5cf6', '#f43f5e', '#14b8a6', '#eab308']

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Patrol Analytics</h2>
          <p className="text-sm text-muted-foreground">Performance metrics and operational insights.</p>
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

      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Completion Rate" value={`${s.completionRate}%`} icon={CheckCircle2} tone="violet" />
        <StatCard label="Verification Success" value={`${s.verificationSuccessRate}%`} icon={Gauge} tone="violet" />
        <StatCard label="Missed Rate" value={`${s.missedRate}%`} icon={AlertTriangle} tone="rose" />
        <StatCard label="Late Rate" value={`${s.lateRate}%`} icon={Clock} tone="amber" />
        <StatCard label="Avg Duration" value={`${s.avgDurationMin}m`} icon={Activity} tone="sky" />
        <StatCard label="Incidents" value={s.incidentCount} icon={TrendingUp} tone="violet" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Daily patrols & incidents */}
        <SectionCard title="Daily Patrols & Incidents" description="Last 7 days">
          <ChartContainer config={dailyConfig} className="h-[280px] w-full">
            <AreaChart data={dailyData} margin={{ left: 4, right: 8, top: 8 }}>
              <defs>
                <linearGradient id="patrolGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.5} />
                  <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.05} />
                </linearGradient>
                <linearGradient id="incGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.5} />
              <XAxis dataKey="date" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis tickLine={false} axisLine={false} fontSize={11} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Area dataKey="patrols" type="monotone" stroke="#8b5cf6" strokeWidth={2} fill="url(#patrolGrad)" />
              <Area dataKey="incidents" type="monotone" stroke="#f43f5e" strokeWidth={2} fill="url(#incGrad)" />
              <ChartLegend content={<ChartLegendContent />} />
            </AreaChart>
          </ChartContainer>
        </SectionCard>

        {/* Verification outcomes */}
        <SectionCard title="Checkpoint Verification Outcomes" description="All checkpoint submissions">
          <ChartContainer config={verConfig} className="h-[280px] w-full">
            <BarChart data={verData} margin={{ left: 4, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.5} />
              <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis tickLine={false} axisLine={false} fontSize={11} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="value" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ChartContainer>
        </SectionCard>

        {/* Incident types */}
        <SectionCard title="Incident Type Breakdown" description="Distribution of reported incidents">
          {incidentData.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground/70">No incidents reported</p>
          ) : (
            <ChartContainer config={{}} className="h-[280px] w-full">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey="name" />} />
                <Pie data={incidentData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={90} paddingAngle={2}>
                  {incidentData.map((_, i) => <Cell key={i} fill={incidentColors[i % incidentColors.length]} />)}
                </Pie>
              </PieChart>
            </ChartContainer>
          )}
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            {incidentData.map((d, i) => (
              <div key={d.name} className="flex items-center gap-1.5 text-xs">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: incidentColors[i % incidentColors.length] }} />
                <span className="text-slate-600 dark:text-slate-300">{d.name}</span>
                <span className="font-semibold text-foreground">{d.value}</span>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>
    </div>
  )
}