'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import MediaItemView, { KIND_LABEL, MediaThumb } from './MediaItemView'
import PictureSlides from './PictureSlides'
import type { ProductMediaItem } from '@/lib/catalog/product-media-shared'

/** Stage + thumbnail strip over any mix of kinds; with `slides`, arrows and dots on the stage instead of the strip.
 * Documents are left to DocumentList. */
export default function ProductMediaGallery({
  items,
  ar = false,
  aspect = 'aspect-square',
  slides = false,
  emptyNode = null,
}: {
  items: ProductMediaItem[]
  ar?: boolean
  aspect?: string
  slides?: boolean
  emptyNode?: React.ReactNode
}) {
  const t = useTranslations('ui.media')
  // i18n-keys: ui.media.kind.*
  const kindLabel = (kind: ProductMediaItem['kind']) => (KIND_LABEL[kind] ? t(`kind.${kind}`) : kind)
  const shown = useMemo(() => items.filter(m => m.kind !== 'document'), [items])
  const [sel, setSel] = useState(0)
  // A new selection (variant switch) starts at its first item.
  const key = shown.map(m => m.id).join(',')
  useEffect(() => setSel(0), [key])
  if (shown.length === 0) return <>{emptyNode}</>
  if (slides) {
    return (
      <PictureSlides
        key={key}
        className={aspect}
        slides={shown.map((m, i) => ({
          key: m.id,
          label: t('itemLabel', { kind: kindLabel(m.kind), number: i + 1 }),
          node: <MediaItemView m={m} ar={ar} />,
          caption: m.kind === 'audio' ? null : m.caption,
          own: m.kind !== 'image',
        }))}
      />
    )
  }
  const cur = shown[Math.min(sel, shown.length - 1)]
  return (
    <div className="space-y-3">
      <div className={`${aspect} overflow-hidden rounded-xl border border-border-default bg-surface-secondary`}>
        <MediaItemView key={cur.id} m={cur} ar={ar} />
      </div>
      {cur.caption && cur.kind !== 'audio' && <p className="text-xs text-foreground-muted">{cur.caption}</p>}
      {shown.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {shown.map((m, i) => (
            <button
              key={m.id}
              type="button"
              title={kindLabel(m.kind)}
              aria-label={t('itemLabel', { kind: kindLabel(m.kind), number: i + 1 })}
              aria-pressed={i === sel}
              onClick={() => setSel(i)}
              className={`h-14 w-14 overflow-hidden rounded-lg border-2 transition-colors ${i === sel ? 'border-accent-500' : 'border-border-default hover:border-border-secondary'}`}
            >
              <MediaThumb m={m} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
