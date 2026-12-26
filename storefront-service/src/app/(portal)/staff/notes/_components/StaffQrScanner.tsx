'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'

interface Props {
  onResult: (text: string) => void
  onClose: () => void
}

// Scans an invoice / order QR or barcode with the device camera and hands back the decoded text
// (an order number), which the form uses as the customer search. Camera-only, no image upload.
export default function StaffQrScanner({ onResult, onClose }: Props) {
  const t = useTranslations('portal.staffNotes.scanner')
  const tc = useTranslations('common')
  const videoRef = useRef<HTMLVideoElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let stop: (() => void) | null = null
    let cancelled = false
    ;(async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser')
        const reader = new BrowserMultiFormatReader()
        if (!videoRef.current || cancelled) return
        const controls = await reader.decodeFromVideoDevice(undefined, videoRef.current, result => {
          if (result) {
            const text = result.getText()
            controls.stop()
            onResult(text)
          }
        })
        stop = () => controls.stop()
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
      stop?.()
    }
  }, [onResult])

  return (
    <div className="fixed inset-0 z-[100] bg-black flex flex-col">
      <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <p className="text-sm font-medium">{t('title')}</p>
        <button type="button" onClick={onClose} className="min-h-11 max-md:min-h-control shrink-0 text-sm px-4 py-1.5 rounded-lg bg-white/15">
          {tc('actions.close')}
        </button>
      </div>
      <video ref={videoRef} className="min-h-0 flex-1 w-full object-cover" muted playsInline />
      {failed && <p className="text-center text-sm text-red-300 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{t('cameraError')}</p>}
    </div>
  )
}
