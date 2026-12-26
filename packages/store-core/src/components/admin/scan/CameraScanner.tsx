'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import type { IScannerControls } from '@zxing/browser'
import { Flashlight, FlashlightOff, X } from 'lucide-react'

const FORMATS = [
  'QR_CODE', 'DATA_MATRIX', 'EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128', 'CODE_39', 'CODE_93', 'ITF', 'CODABAR',
] as const
const CONSTRAINTS: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
}
const SAME_CODE_MS = 2500

type CameraError = 'insecure' | 'blocked' | 'notFound' | 'inUse' | 'unsupported' | 'unavailable'

/** The `cameraScan.errors.*` key for a failed camera start. */
export function cameraErrorKey(err: unknown): CameraError {
  if (window.isSecureContext === false) return 'insecure'
  const name = (err as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'blocked'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'notFound'
  if (name === 'NotReadableError' || name === 'AbortError') return 'inUse'
  if (!navigator.mediaDevices?.getUserMedia) return 'unsupported'
  return 'unavailable'
}

interface ViewportProps {
  onCode: (code: string) => void
  paused?: boolean
  hint?: string
  className?: string
}

/** Live rear-camera view reading QR and 1D barcodes. Unmounting releases the camera. */
export function ScannerViewport({ onCode, paused = false, hint, className = '' }: ViewportProps) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const boxRef = useRef<HTMLDivElement>(null)
  const controlsRef = useRef<IScannerControls | null>(null)
  const onCodeRef = useRef(onCode)
  const pausedRef = useRef(paused)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState<CameraError | ''>('')
  const [torch, setTorch] = useState<boolean | null>(null)

  useEffect(() => {
    onCodeRef.current = onCode
    pausedRef.current = paused
  }, [onCode, paused])

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    // A video element per attempt: a late stop() from an earlier one cannot blank the current stream.
    const video = document.createElement('video')
    video.muted = true
    video.autoplay = true
    video.setAttribute('playsinline', '')
    video.className = 'absolute inset-0 h-full w-full object-cover'
    box.appendChild(video)

    let cancelled = false
    let controls: IScannerControls | null = null
    let last = { code: '', at: 0 }
    const stop = () => {
      const tracks = (video.srcObject as MediaStream | null)?.getTracks?.() ?? []
      // With the torch available stop() returns a promise that can reject on an ended track.
      Promise.resolve(controls?.stop()).catch(() => {})
      tracks.forEach(track => track.stop())
      controls = null
      controlsRef.current = null
    }
    setError('')
    setTorch(null)

    // The decoder is large: load it only when a scanner actually opens.
    async function start(target: HTMLVideoElement) {
      const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
        import('@zxing/browser'),
        import('@zxing/library'),
      ])
      if (cancelled) return
      const hints = new Map<any, any>([
        [DecodeHintType.POSSIBLE_FORMATS, FORMATS.map(f => BarcodeFormat[f])],
        [DecodeHintType.TRY_HARDER, true],
      ])
      const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 100, delayBetweenScanSuccess: 1000 })
      controls = await reader.decodeFromConstraints(CONSTRAINTS, target, result => {
        if (!result || cancelled || pausedRef.current) return
        const code = result.getText().trim()
        const now = Date.now()
        if (!code || (code === last.code && now - last.at < SAME_CODE_MS)) return
        last = { code, at: now }
        navigator.vibrate?.(60)
        onCodeRef.current(code)
      })
      if (cancelled) return stop()
      controlsRef.current = controls
      if (controls.switchTorch) setTorch(false)
    }
    start(video).catch(err => {
      if (!cancelled) setError(cameraErrorKey(err))
    })

    return () => {
      cancelled = true
      stop()
      video.remove()
    }
  }, [attempt])

  function toggleTorch() {
    const next = !torch
    Promise.resolve(controlsRef.current?.switchTorch?.(next))
      .then(() => setTorch(next))
      .catch(() => setTorch(null))
  }

  return (
    <div className={`relative overflow-hidden bg-black text-white ${className}`}>
      <div ref={boxRef} className="absolute inset-0" />
      {error ? (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
          {/* i18n-keys: admin.commerce.cameraScan.errors.* */}
          <p className="max-w-xs text-sm">{t(`cameraScan.errors.${error}`)}</p>
          <button type="button" onClick={() => setAttempt(a => a + 1)} className="h-11 max-md:h-control rounded-xl bg-white/15 px-5 text-sm font-semibold hover:bg-white/25">
            {tc('actions.retry')}
          </button>
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <div className="relative aspect-[4/3] w-4/5 max-w-sm rounded-2xl" style={{ boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)' }}>
            <span className="absolute start-0 top-0 h-8 w-8 rounded-ss-2xl border-s-4 border-t-4 border-white" />
            <span className="absolute end-0 top-0 h-8 w-8 rounded-se-2xl border-e-4 border-t-4 border-white" />
            <span className="absolute bottom-0 start-0 h-8 w-8 rounded-es-2xl border-b-4 border-s-4 border-white" />
            <span className="absolute bottom-0 end-0 h-8 w-8 rounded-ee-2xl border-b-4 border-e-4 border-white" />
          </div>
          <p className="relative mt-4 px-4 text-center text-sm text-white/80">{hint ?? t('cameraScan.hint')}</p>
        </div>
      )}
      {torch !== null && !error && (
        <button
          type="button"
          onClick={toggleTorch}
          aria-pressed={torch}
          aria-label={torch ? t('cameraScan.torchOff') : t('cameraScan.torchOn')}
          title={torch ? t('cameraScan.torchOff') : t('cameraScan.torchOn')}
          className="absolute bottom-4 end-4 inline-flex h-12 max-md:h-control w-12 max-md:w-control items-center justify-center rounded-full bg-black/60 text-white"
        >
          {torch ? <FlashlightOff className="h-5 w-5" /> : <Flashlight className="h-5 w-5" />}
        </button>
      )}
    </div>
  )
}

interface DialogProps {
  open: boolean
  onClose: () => void
  /** Resolve to null to close, or to a message that keeps the camera open for another try. */
  onCode: (code: string) => Promise<string | null>
  title?: string
}

export function CameraScanDialog(props: DialogProps) {
  if (!props.open || typeof document === 'undefined') return null
  return createPortal(<ScanDialogBody {...props} />, document.body)
}

function ScanDialogBody({ onClose, onCode, title }: DialogProps) {
  const t = useTranslations('admin.commerce')
  const heading = title ?? t('cameraScan.title')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const busyRef = useRef(false)
  const aliveRef = useRef(true)
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    aliveRef.current = true
    const opener = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onCloseRef.current()
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      aliveRef.current = false
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = overflow
      opener?.focus?.()
    }
  }, [])

  async function handle(code: string) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setProblem('')
    let message: string | null
    try {
      message = await onCode(code)
    } catch {
      message = t('cameraScan.lookupFailed')
    }
    busyRef.current = false
    if (!aliveRef.current) return
    setBusy(false)
    if (message === null) onCloseRef.current()
    else setProblem(message)
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={heading} className="fixed inset-0 z-[1200] flex flex-col bg-black text-white">
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <h2 className="truncate text-base font-semibold" title={heading}>{heading}</h2>
        <button ref={closeRef} type="button" onClick={onClose} aria-label={t('cameraScan.close')} title={t('cameraScan.close')} className="relative inline-flex h-control w-control hit-44 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20">
          <X className="h-4 w-4" />
        </button>
      </div>
      <ScannerViewport onCode={handle} paused={busy} className="min-h-0 flex-1" />
      <p aria-live="polite" className={`shrink-0 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 text-center text-sm ${problem && !busy ? 'text-amber-300' : 'text-white/70'}`}>
        {busy ? t('cameraScan.lookingUp') : problem || t('cameraScan.holdSteady')}
      </p>
    </div>
  )
}
