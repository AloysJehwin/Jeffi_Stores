'use client'

import { useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { PackPhoto } from '@/lib/packing/types'

interface Props {
  photos: PackPhoto[]
  locked?: boolean
  onUpload: (file: File) => Promise<void>
}

/** Rear-camera capture on a tablet, a file picker on a desktop; thumbnails open the full photo in a new tab. */
export default function PhotoCapture({ photos, locked, onUpload }: Props) {
  const t = useTranslations('admin.packing')
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  async function pick(files: FileList | null) {
    const f = files?.[0]
    if (!f) return
    setBusy(true)
    try {
      await onUpload(f)
    } finally {
      setBusy(false)
      if (ref.current) ref.current.value = ''
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-secondary">{t('photos.title')}</h3>
        <button type="button" disabled={busy || locked} onClick={() => ref.current?.click()} className="inline-flex h-control items-center gap-1.5 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50">
          <Camera className="h-4 w-4" />
          {busy ? t('photos.uploading') : t('photos.take')}
        </button>
        <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden" aria-label={t('photos.take')} onChange={e => pick(e.target.files)} />
      </div>
      {photos.length === 0 ? (
        <p className="mt-2 text-xs text-foreground-muted">{t('photos.none')}</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-2">
          {photos.map(p => (
            <li key={p.id}>
              <a href={p.url} target="_blank" rel="noopener noreferrer" title={p.kind}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={t('photos.alt', { kind: p.kind })} className="h-14 w-14 rounded-lg border border-border-default object-cover" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
