'use client'

import { useState } from 'react'
import type { PictureShape, SpotPicture } from '@/lib/showcase/spots'
import { useTranslations } from 'next-intl'
import { ImagePlus, Loader2, X } from 'lucide-react'
import { PopCheck } from '../../fx'
import { errorCls } from '../../ui'
import PictureDialog from './PictureDialog'
import { uploadShowcaseImage } from './useShowcaseDetails'

// One picture: a square that shows what is there, with a way to take it off. It uploads on pick, or with `onPicture`
// opens the picture dialog (free photos, AI, upload).

export default function ImageField({
  value,
  onChange,
  kind,
  label,
  className = 'h-24 w-24',
  fit = 'cover',
  siteId,
  subject = '',
  shape,
  onPicture,
}: {
  value: string | null | undefined
  onChange: (url: string | null) => void
  kind: 'logo' | 'service' | 'work' | 'avatar'
  label: string
  className?: string
  fit?: 'cover' | 'contain'
  /** The site the picture is for; absent until a new site's draft is saved. */
  siteId?: string | null
  /** With `onPicture`: what the picture should show, the dialog's first search. */
  subject?: string
  shape?: PictureShape
  onPicture?: (p: SpotPicture) => void | boolean | Promise<void | boolean>
}) {
  const t = useTranslations('controller.ecom')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)

  async function pick(file: File) {
    setBusy(true)
    setError(null)
    try {
      onChange(await uploadShowcaseImage(file, kind, siteId))
    } catch (e) {
      setError((e as Error).message || t('showcase.upload.failed'))
    } finally {
      setBusy(false)
    }
  }

  const square = 'ecom-focus flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border border-dashed border-border-default bg-surface text-center transition-colors hover:border-accent-500'
  const face = value ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={value} alt="" className={`h-full w-full ${fit === 'contain' ? 'object-contain p-2' : 'object-cover'}`} />
  ) : busy ? (
    <span className="relative grid h-full w-full place-items-center">
      <span aria-hidden className="ecom-shimmer absolute inset-0" />
      <Loader2 className="relative h-5 w-5 animate-spin text-foreground-muted" />
    </span>
  ) : (
    <>
      <ImagePlus className="h-5 w-5 text-foreground-muted" />
      <span className="max-w-full break-words px-1 text-[11px] leading-tight text-foreground-muted">{label}</span>
    </>
  )
  const name = value ? t('showcase.upload.change', { label }) : label

  return (
    <div className="shrink-0">
      <div className={`relative ${className}`}>
        {onPicture ? (
          <button type="button" onClick={() => setChoosing(true)} aria-label={name} aria-haspopup="dialog" className={square}>
            {face}
          </button>
        ) : (
          <label className={square}>
            {face}
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.webp"
              className="sr-only"
              aria-label={name}
              disabled={busy}
              onChange={e => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void pick(f)
              }}
            />
          </label>
        )}
        {/* phone-controls: keep (24px face; its ::before tap area is already 44) */}
        {value && !busy && (
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={t('showcase.upload.remove', { label })}
            className="ecom-focus absolute -end-2 -top-2 grid h-6 w-6 place-items-center rounded-full border border-border-default bg-surface-elevated text-foreground-muted shadow-sm hover:text-foreground before:absolute before:-inset-2.5 before:content-['']"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        {value && !busy && <PopCheck className="org-burgundy-bg pointer-events-none absolute -bottom-1.5 -end-1.5 h-5 w-5" />}
        {value && busy && (
          <span className="absolute inset-0 grid place-items-center rounded-xl bg-white/70">
            <Loader2 className="h-5 w-5 animate-spin text-foreground-muted" />
          </span>
        )}
      </div>
      {choosing && onPicture && (
        <PictureDialog subject={subject} shape={shape} uploadKind={kind === 'service' ? 'service' : 'work'} siteId={siteId ?? null} onPick={onPicture} onClose={() => setChoosing(false)} />
      )}
      {error && <p role="alert" className={`mt-1 max-w-[12rem] break-words text-[11px] ${errorCls}`}>{error}</p>}
    </div>
  )
}
