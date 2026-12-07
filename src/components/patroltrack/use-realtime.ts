'use client'
import { useEffect, useRef, useState, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { LiveGuard } from '@/lib/types'

interface RealtimeState {
  connected: boolean
  liveGuards: LiveGuard[]
  sosAlert: any | null
  checkpointUpdate: any | null
  notification: any | null
  clearSos: () => void
  clearCheckpointUpdate: () => void
  clearNotification: () => void
  pushPosition: (pos: Partial<LiveGuard> & { guardId: string }) => void
  activateSos: (data: { guardId: string; guardName: string; lat: number; lng: number; accuracy: number; locationLabel?: string; message?: string }) => void
  broadcastNotification: (data: { type: string; title: string; message: string; priority?: string }) => void
}

export function useRealtime(): RealtimeState {
  const socketRef = useRef<Socket | null>(null)
  const [connected, setConnected] = useState(false)
  const [liveGuards, setLiveGuards] = useState<LiveGuard[]>([])
  const [sosAlert, setSosAlert] = useState<any | null>(null)
  const [checkpointUpdate, setCheckpointUpdate] = useState<any | null>(null)
  const [notification, setNotification] = useState<any | null>(null)

  useEffect(() => {
    const socket = io('/?XTransformPort=3003', {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1500,
      timeout: 10000,
    })
    socketRef.current = socket

    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))

    socket.on('guards:snapshot', (guards: LiveGuard[]) => setLiveGuards(guards))
    socket.on('guard:position', (pos: LiveGuard) => {
      setLiveGuards((prev) => {
        const idx = prev.findIndex((g) => g.guardId === pos.guardId)
        if (idx >= 0) {
          const copy = [...prev]
          copy[idx] = pos
          return copy
        }
        return [...prev, pos]
      })
    })

    socket.on('sos:alert', (alert: any) => setSosAlert(alert))
    socket.on('sos:resolved', () => setSosAlert(null))
    socket.on('checkpoint:update', (data: any) => setCheckpointUpdate(data))
    socket.on('notification', (n: any) => setNotification(n))

    return () => {
      socket.disconnect()
    }
  }, [])

  // ── API polling fallback for SOS alerts ──
  // On Vercel/production, the Socket.IO service (port 3003) may not be available.
  // This polls the emergency API every 5 seconds and shows the popup if there's
  // an active emergency that hasn't been seen yet. Works alongside Socket.IO —
  // whichever delivers the alert first shows the popup.
  // Acknowledged alert IDs are stored in localStorage so the popup doesn't
  // reappear on page refresh for an already-acknowledged emergency.
  const SEEN_ALERTS_KEY = 'patroltrack_acknowledged_sos_alerts'
  const getSeenAlertIds = useCallback((): Set<string> => {
    try {
      const stored = typeof window !== 'undefined' ? localStorage.getItem(SEEN_ALERTS_KEY) : null
      return new Set(stored ? JSON.parse(stored) : [])
    } catch {
      return new Set()
    }
  }, [])

  const saveSeenAlertId = useCallback((id: string) => {
    try {
      const seen = getSeenAlertIds()
      seen.add(id)
      if (typeof window !== 'undefined') {
        localStorage.setItem(SEEN_ALERTS_KEY, JSON.stringify([...seen]))
      }
    } catch {}
  }, [getSeenAlertIds])

  const removeSeenAlertId = useCallback((id: string) => {
    try {
      const seen = getSeenAlertIds()
      seen.delete(id)
      if (typeof window !== 'undefined') {
        localStorage.setItem(SEEN_ALERTS_KEY, JSON.stringify([...seen]))
      }
    } catch {}
  }, [getSeenAlertIds])

  const { data: emergencyData } = useQuery({
    queryKey: ['emergency-active'],
    queryFn: api.emergency,
    refetchInterval: 5000,
  })

  useEffect(() => {
    if (!emergencyData?.alerts) return
    const seenAlertIds = getSeenAlertIds()
    // Find the most recent active emergency
    const activeAlert = emergencyData.alerts.find((a) => a.status === 'ACTIVE')
    if (activeAlert && !seenAlertIds.has(activeAlert.id)) {
      saveSeenAlertId(activeAlert.id)
      // Only set if not already showing (don't override Socket.IO)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSosAlert((prev) => prev ?? {
        id: activeAlert.id,
        guardId: activeAlert.guardId,
        guardName: activeAlert.guardName,
        lat: activeAlert.lat,
        lng: activeAlert.lng,
        accuracy: activeAlert.accuracy,
        locationLabel: activeAlert.locationLabel,
        message: activeAlert.message,
        status: activeAlert.status,
        timestamp: new Date(activeAlert.createdAt).getTime(),
      })
    }
    // Auto-clear popup when no more active emergencies (resolved via API or supervisor dashboard)
    if (!activeAlert) {
      setSosAlert((prev) => {
        if (prev && prev.id && !String(prev.id).startsWith('sos-')) {
          const stillActive = emergencyData.alerts.find((a) => a.id === prev.id && a.status === 'ACTIVE')
          if (!stillActive) return null
        }
        return prev
      })
    }
    // Clear seen alerts that are no longer active (so a new SOS from the same guard shows the popup)
    for (const a of emergencyData.alerts) {
      if (a.status !== 'ACTIVE') {
        removeSeenAlertId(a.id)
      }
    }
  }, [emergencyData, getSeenAlertIds, saveSeenAlertId, removeSeenAlertId])

  const pushPosition = useCallback((pos: Partial<LiveGuard> & { guardId: string }) => {
    socketRef.current?.emit('guard:position', pos)
  }, [])

  const activateSos = useCallback((data: { guardId: string; guardName: string; lat: number; lng: number; accuracy: number; locationLabel?: string; message?: string }) => {
    socketRef.current?.emit('sos:activate', data)
  }, [])

  const broadcastNotification = useCallback((data: { type: string; title: string; message: string; priority?: string }) => {
    socketRef.current?.emit('notification:broadcast', data)
  }, [])

  const clearSos = useCallback(() => setSosAlert(null), [])
  const clearCheckpointUpdate = useCallback(() => setCheckpointUpdate(null), [])
  const clearNotification = useCallback(() => setNotification(null), [])

  return {
    connected,
    liveGuards,
    sosAlert,
    checkpointUpdate,
    notification,
    clearSos,
    clearCheckpointUpdate,
    clearNotification,
    pushPosition,
    activateSos,
    broadcastNotification,
  }
}