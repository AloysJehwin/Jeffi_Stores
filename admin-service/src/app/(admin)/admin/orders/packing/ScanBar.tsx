'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, ScanLine } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { CameraScanDialog } from '@/components/admin/scan/CameraScanner'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

/** The always-ready scan field. A keyboard-wedge scanner types the code fast and ends with Enter; the camera button does the same job. */
export default function ScanBar({ onScan }: { onScan: (code: string) => Promise<void> | void }) {
  const t = useTranslations('admin.packing')
  const placeholder = useStoreIsIndia() ? t('scan.placeholder') : t('scan.abroad.placeholder')
  const ref = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [camera, setCamera] = useState(false)

  const submit = useCallback(
    async (raw: string) => {
      const code = raw.trim()
      setValue('')
      if (code) await onScan(code)
      ref.current?.focus()
    },
    [onScan]
  )

  // A scanner keeps typing even after a click elsewhere: any printable key with no field in focus goes to the scan box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      if (e.ctrlKey || e.metaKey || e.altKey || (el && (TYPING.has(el.tagName) || el.isContentEditable))) return
      if (e.key === '/' || e.key.length === 1) {
        ref.current?.focus()
        if (e.key === '/') e.preventDefault()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <ScanLine className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <input
            ref={ref}
            autoFocus
            value={value}
            onChange={e => setValue(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                submit(value)
              }
            }}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder={placeholder}
            aria-label={placeholder}
            className="h-control w-full rounded-lg border border-border-default bg-surface ps-9 pe-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500/40"
          />
        </div>
        <button type="button" onClick={() => setCamera(true)} aria-label={t('scan.camera')} title={t('scan.camera')} className="inline-flex h-control aspect-square items-center justify-center rounded-lg border border-border-default text-foreground hover:bg-surface-secondary">
          <Camera className="h-4 w-4" />
        </button>
      </div>
      <CameraScanDialog
        open={camera}
        onClose={() => setCamera(false)}
        title={t('scan.cameraTitle')}
        onCode={async code => {
          await onScan(code)
          return null
        }}
      />
    </>
  )
}
