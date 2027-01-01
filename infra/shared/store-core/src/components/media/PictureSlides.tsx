'use client'

import { useRef, useState, type KeyboardEvent, type ReactNode, type TouchEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslations } from 'next-intl'

export interface Slide {
  key: string
  label: string
  node: ReactNode
  caption?: string | null
  /** Has controls of its own (a player, a 3D model): the dots stand below it and a swipe is its own. */
  own?: boolean
}

const MAX_DOTS = 8
const arrow =
  'control-md control-icon absolute top-1/2 z-10 flex -translate-y-1/2 items-center justify-center !rounded-full border border-border-default bg-surface-elevated text-foreground shadow-sm hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'

/** One picture at a time in a frame: arrows at its sides, a dot for each at its foot. `className` sizes the frame, which
 * never takes its height from what it holds. */
export default function PictureSlides({ slides, className = 'aspect-square' }: { slides: Slide[]; className?: string }) {
  const t = useTranslations('ui.media')
  const [at, setAt] = useState(0)
  const from = useRef<number | null>(null)
  const many = slides.length > 1
  const i = Math.min(at, slides.length - 1)
  const cur = slides[i]
  if (!cur) return null
  const go = (by: number) => setAt((i + by + slides.length) % slides.length)
  const ahead = (el: Element) => (getComputedStyle(el).direction === 'rtl' ? -1 : 1)

  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (cur.own || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    go((e.key === 'ArrowRight' ? 1 : -1) * ahead(e.currentTarget))
  }
  const onTouchEnd = (e: TouchEvent<HTMLElement>) => {
    const moved = from.current == null ? 0 : e.changedTouches[0].clientX - from.current
    from.current = null
    if (Math.abs(moved) > 40) go((moved < 0 ? 1 : -1) * ahead(e.currentTarget))
  }

  return (
    <figure className="flex min-h-0 grow flex-col gap-2">
      <div
        role="group"
        aria-roledescription="carousel"
        aria-label={cur.label}
        className={`relative touch-pan-y overflow-hidden rounded-xl border border-border-default bg-surface-secondary ${className}`}
        {...(many && { onKeyDown: onKey, onTouchStart: (e: TouchEvent) => void (from.current = cur.own ? null : e.touches[0].clientX), onTouchEnd })}
      >
        <div key={cur.key} className={`absolute inset-x-0 top-0 ${many && cur.own ? 'bottom-8' : 'bottom-0'}`}>
          {cur.node}
        </div>
        {many && (
          <>
            {/* globals.css turns the arrows for right-to-left. */}
            <button type="button" onClick={() => go(-1)} aria-label={t('previous')} title={t('previous')} className={`${arrow} start-2`}>
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </button>
            <button type="button" onClick={() => go(1)} aria-label={t('next')} title={t('next')} className={`${arrow} end-2`}>
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
            <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
              <div className="pointer-events-auto flex h-4 items-center rounded-full bg-black/50 px-1">
                {slides.length > MAX_DOTS ? (
                  <span dir="ltr" className="px-1 text-[11px] leading-4 tabular-nums text-white">
                    {i + 1} / {slides.length}
                  </span>
                ) : (
                  slides.map((s, k) => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => setAt(k)}
                      aria-label={s.label}
                      aria-pressed={k === i}
                      className="-my-2 flex h-control w-4 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${k === i ? 'bg-white' : 'bg-white/50'}`} />
                    </button>
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </div>
      {cur.caption && <figcaption className="text-xs text-foreground-muted">{cur.caption}</figcaption>}
    </figure>
  )
}
