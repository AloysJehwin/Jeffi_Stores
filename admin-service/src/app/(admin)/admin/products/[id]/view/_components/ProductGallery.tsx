'use client'

import { useTranslations } from 'next-intl'
import PictureSlides from '@/components/media/PictureSlides'

const PLACEHOLDER =
  'M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z'

export function ImagePlaceholderIcon({ className, strokeWidth }: { className: string; strokeWidth: number }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d={PLACEHOLDER} />
    </svg>
  )
}

/** The pictures of a product whose media are not in product_media. */
export function ProductGallery({ images, name, aspect = 'aspect-square' }: { images: any[]; name: string; aspect?: string }) {
  const t = useTranslations('ui.media')
  if (!images.length) {
    return (
      <div className={`flex items-center justify-center rounded-xl border border-border-default bg-surface-secondary ${aspect}`}>
        <ImagePlaceholderIcon className="h-16 w-16 text-foreground-muted" strokeWidth={1} />
      </div>
    )
  }
  return (
    <PictureSlides
      className={aspect}
      slides={images.map((img, i) => ({
        key: img.id ?? String(i),
        label: t('itemLabel', { kind: t('kind.image'), number: i + 1 }),
        // eslint-disable-next-line @next/next/no-img-element
        node: <img src={img.image_url || img.thumbnail_url} alt={name} className="h-full w-full object-contain" />,
      }))}
    />
  )
}
