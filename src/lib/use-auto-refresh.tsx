'use client'
import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { RefreshCw, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'

export type RefreshInterval = 5000 | 10000 | 30000 | 60000 | false

export function useAutoRefresh(pageKey: string, defaultInterval: number, queryKeysToInvalidate: string[]) {
  const qc = useQueryClient()
  const storageKey = `pt_refresh_${pageKey}`

  const [intervalMs, setIntervalMs] = React.useState<RefreshInterval>(() => {
    if (typeof window === 'undefined') return defaultInterval as RefreshInterval
    const saved = localStorage.getItem(storageKey)
    if (saved === 'false') return false
    const parsed = parseInt(saved)
    if ([5000, 10000, 30000, 60000].includes(parsed)) return parsed as RefreshInterval
    return defaultInterval as RefreshInterval
  })

  const [lastUpdated, setLastUpdated] = React.useState<Date | null>(null)
  const [isRefreshing, setIsRefreshing] = React.useState(false)
  const [connectionOk, setConnectionOk] = React.useState(true)

  const updateInterval = React.useCallback((newInterval: RefreshInterval) => {
    setIntervalMs(newInterval)
    if (typeof window !== 'undefined') {
      localStorage.setItem(storageKey, newInterval === false ? 'false' : String(newInterval))
    }
  }, [storageKey])

  const manualRefresh = React.useCallback(async () => {
    setIsRefreshing(true)
    try {
      await Promise.all(
        queryKeysToInvalidate.map((key) => qc.invalidateQueries({ queryKey: [key] }))
      )
      setLastUpdated(new Date())
      setConnectionOk(true)
    } catch {
      setConnectionOk(false)
    } finally {
      setIsRefreshing(false)
    }
  }, [qc, queryKeysToInvalidate])

  React.useEffect(() => {
    if (!intervalMs) return
    setLastUpdated(new Date())
    const timer = setInterval(() => {
      setLastUpdated(new Date())
      setConnectionOk(true)
    }, intervalMs as number)
    return () => clearInterval(timer)
  }, [intervalMs])

  return {
    intervalMs,
    updateInterval,
    manualRefresh,
    lastUpdated,
    isRefreshing,
    connectionOk,
    isEnabled: intervalMs !== false,
  }
}

export function RefreshControl({
  intervalMs, onIntervalChange, onManualRefresh, lastUpdated, isRefreshing,
}: {
  intervalMs: RefreshInterval
  onIntervalChange: (v: RefreshInterval) => void
  onManualRefresh: () => void
  lastUpdated: Date | null
  isRefreshing: boolean
  connectionOk: boolean
  isEnabled: boolean
}) {
  const formatTime = (d: Date) =>
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

  return (
    <div className="flex items-center gap-2">
      {/* Interval selector */}
      <Select
        value={String(intervalMs)}
        onValueChange={(v) => onIntervalChange(v === 'false' ? false : parseInt(v) as RefreshInterval)}
      >
        <SelectTrigger className="h-7 w-[70px] text-[10px]">
          <Zap className="mr-1 h-3 w-3" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="5000">5 seconds</SelectItem>
          <SelectItem value="10000">10 seconds</SelectItem>
          <SelectItem value="30000">30 seconds</SelectItem>
          <SelectItem value="60000">60 seconds</SelectItem>
          <SelectItem value="false">Off</SelectItem>
        </SelectContent>
      </Select>

      {/* Manual refresh button */}
      <Button
        variant="ghost"
        size="sm"
        className="h-7 px-2"
        onClick={onManualRefresh}
        disabled={isRefreshing}
      >
        <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')} />
      </Button>

      {/* Last refresh time */}
      {lastUpdated && (
        <span className="text-[9px] text-muted-foreground/50">
          · {formatTime(lastUpdated)}
        </span>
      )}
    </div>
  )
}