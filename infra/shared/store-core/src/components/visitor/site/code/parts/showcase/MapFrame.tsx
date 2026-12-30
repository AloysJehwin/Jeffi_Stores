'use client'

import { useState } from 'react'
import { MapPin, Navigation } from 'lucide-react'

// The BusinessMap part: Google's map of the business's place in a frame that loads as it scrolls near, and a link for
// directions. On a site in Europe the frame waits for a tap: Google's map (and its cookies) load only once asked for.

export default function MapFrame({
  embedUrl,
  directionsUrl,
  consent,
  title,
  showLabel,
  consentNote,
  directionsLabel,
  className,
}: {
  embedUrl: string
  directionsUrl: string
  consent: boolean
  title: string
  showLabel: string
  consentNote: string
  directionsLabel: string
  className?: string
}) {
  const [shown, setShown] = useState(!consent)
  return (
    <figure className={className ?? 'overflow-hidden rounded-2xl border border-border-default bg-surface'}>
      <div className="relative aspect-[4/3] w-full bg-surface-secondary sm:aspect-[16/9]">
        {shown ? (
          <iframe src={embedUrl} title={title} loading="lazy" referrerPolicy="no-referrer" allowFullScreen className="absolute inset-0 h-full w-full border-0" />
        ) : (
          <button type="button" onClick={() => setShown(true)} className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
            <MapPin aria-hidden="true" className="h-8 w-8 text-primary-600" />
            <span className="text-base font-medium text-foreground">{showLabel}</span>
            <span className="max-w-sm text-sm text-foreground-muted">{consentNote}</span>
          </button>
        )}
      </div>
      <figcaption className="flex justify-end px-4 py-3">
        <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary-700 hover:underline">
          <Navigation aria-hidden="true" className="h-4 w-4" />
          {directionsLabel}
        </a>
      </figcaption>
    </figure>
  )
}
