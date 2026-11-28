'use client'
import * as React from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Button } from '@/components/ui/button'
import { ScanLine, CheckCircle2, AlertTriangle, Loader2, FlaskConical, RefreshCw, Clock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { toast } from 'sonner'

interface BarcodeVerificationProps {
  checkpointId: string
  checkpointCode: string
  checkpointName: string
  patrolSessionId: string
  onValidated: (result: { tokenId: string; scanTimestamp: string; verificationMode: string }) => void
  onCancel: () => void
}

type VerifyState = 'generating' | 'ready' | 'scanning' | 'success' | 'error'

export function BarcodeVerification({
  checkpointId, checkpointCode, checkpointName, patrolSessionId, onValidated, onCancel,
}: BarcodeVerificationProps) {
  const [state, setState] = React.useState<VerifyState>('generating')
  const [tokenString, setTokenString] = React.useState<string | null>(null)
  const [tokenId, setTokenId] = React.useState<string | null>(null)
  const [expiresAt, setExpiresAt] = React.useState<string | null>(null)
  const [errorMessage, setErrorMessage] = React.useState('')
  const scanningRef = React.useRef(false)

  const generateBarcode = React.useCallback(async () => {
    setState('generating')
    setTokenString(null)
    setTokenId(null)
    setExpiresAt(null)
    setErrorMessage('')

    try {
      const { token } = await api.generateToken(checkpointId, patrolSessionId, 60)
      setTokenString(token.token)
      setTokenId(token.id)
      setExpiresAt(token.expiresAt)
      setState('ready')
    } catch (err: any) {
      setState('error')
      setErrorMessage(err?.message || 'Failed to generate barcode. Please try again.')
    }
  }, [checkpointId, patrolSessionId])

  React.useEffect(() => {
    generateBarcode()
  }, [generateBarcode])

  const simulateScan = React.useCallback(async () => {
    if (scanningRef.current || !tokenString) return
    scanningRef.current = true
    setState('scanning')

    await new Promise((resolve) => setTimeout(resolve, 1200))

    try {
      const result = await api.validateToken(
        tokenString,
        checkpointId,
        patrolSessionId,
        'simulated',
        'SIMULATED',
      )

      if (result.valid) {
        setState('success')
        toast.success('Barcode Verified Successfully')
        setTimeout(() => {
          onValidated({
            tokenId: result.tokenId!,
            scanTimestamp: result.scanTimestamp!,
            verificationMode: 'SIMULATED',
          })
        }, 1500)
      } else {
        setState('error')
        setErrorMessage(result.message || 'Barcode validation failed.')
        scanningRef.current = false
      }
    } catch (err: any) {
      setState('error')
      setErrorMessage('Unable to validate the barcode. Please try again.')
      scanningRef.current = false
    }
  }, [tokenString, checkpointId, patrolSessionId, onValidated])

  const expiryText = expiresAt
    ? new Date(expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '—'

  return (
    <div className="space-y-4">
      <div className="glass rounded-xl border border-white/10 bg-white/5 p-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-foreground">Checkpoint Verification</p>
            <p className="text-xs text-muted-foreground">{checkpointCode} · {checkpointName}</p>
          </div>
          <div className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            <FlaskConical className="h-2.5 w-2.5" /> Test Mode
          </div>
        </div>
      </div>

      {state === 'generating' && (
        <div className="space-y-3 py-8 text-center">
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-violet-400" />
          <p className="text-sm font-medium text-foreground">Generating checkpoint barcode...</p>
        </div>
      )}

      {state === 'ready' && tokenString && (
        <div className="space-y-4">
          <div className="glass rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="flex flex-col items-center gap-3">
              <div className="rounded-xl border border-white/10 bg-white p-4">
                <QRCodeSVG value={tokenString} size={180} level="M" />
              </div>
              <div className="text-center">
                <p className="font-mono text-sm font-bold text-foreground">{tokenString}</p>
                <p className="mt-1 flex items-center justify-center gap-1 text-[10px] text-muted-foreground">
                  <Clock className="h-2.5 w-2.5" /> Expires at {expiryText}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Button onClick={simulateScan} className="w-full bg-violet-600 hover:bg-violet-700 text-white" size="lg">
              <ScanLine className="mr-2 h-5 w-5" /> Simulate Barcode Scan
            </Button>
                        <p className="text-center text-[10px] text-muted-foreground/50">
              This button simulates a physical barcode scanner reading the checkpoint barcode.
            </p>
          </div>
        </div>
      )}

      {state === 'scanning' && (
        <div className="space-y-4 py-8 text-center">
          <div className="relative mx-auto h-20 w-20">
            <div className="absolute inset-0 animate-ping rounded-full bg-violet-500/20" />
            <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-violet-500/15 ring-4 ring-violet-500/20">
              <ScanLine className="h-8 w-8 animate-pulse text-violet-500" />
            </div>
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">Scanning barcode...</p>
            <p className="mt-1 text-xs text-muted-foreground">Validating checkpoint token</p>
          </div>
          <div className="relative mx-auto h-1 w-48 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
            <div className="absolute h-full w-1/3 animate-[loading_1s_ease-in-out_infinite] rounded-full bg-violet-500" />
          </div>
        </div>
      )}

      {state === 'success' && (
        <div className="space-y-3 py-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-violet-500/15 ring-4 ring-violet-500/20">
            <CheckCircle2 className="h-8 w-8 text-violet-500" />
          </div>
          <div>
            <p className="text-sm font-bold text-foreground">Barcode Verified Successfully</p>
            <p className="mt-1 text-xs text-muted-foreground">{checkpointCode} · {checkpointName}</p>
            <p className="mt-1 text-[10px] text-muted-foreground/50">Scan method: SIMULATED</p>
          </div>
          <p className="text-[10px] text-muted-foreground/50">Opening checkpoint camera...</p>
        </div>
      )}

      {state === 'error' && (
        <div className="space-y-3 py-6 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-rose-500" />
          <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{errorMessage}</p>
          <Button onClick={generateBarcode} className="bg-violet-600 hover:bg-violet-700">
            <RefreshCw className="mr-1.5 h-4 w-4" /> Try Again
          </Button>
        </div>
      )}
    </div>
  )
}