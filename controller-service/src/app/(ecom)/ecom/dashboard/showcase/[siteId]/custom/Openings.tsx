'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ExternalLink, Loader2, Monitor, Smartphone } from 'lucide-react'
import { forward, fromStart, scrolled } from '@/lib/shared/reading-direction'
import { Card } from '../../../_components/Card'
import { Segmented } from '../../../../_ui'
import { primaryBtn, secondaryBtn } from '../../../../onboard/ui'
import { customPreviewUrl } from './api'
import DesignFrame, { type FrameKind } from './DesignFrame'
import StepBar from './StepBar'

// The two openings made from the owner's wishes, as a phone or a computer shows them; the one chosen sets the style
// the rest of the page is made in. On a phone one fills the width: a swipe or a tap on its number brings the other, and
// "Take this one" stays at the foot of the screen for the one in view. From md up they stand side by side, each with
// its own button.

const smooth = (): ScrollBehavior => (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')

export default function Openings({ siteId, tenantSlug, openings, busy, problem, onChoose }: {
  siteId: string
  tenantSlug: string
  openings: { name: string; idea: string }[]
  busy: number | null
  /** Why the last choice did not get through. */
  problem?: ReactNode
  onChoose: (index: number) => void
}) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const [kind, setKind] = useState<FrameKind>('phone')
  const [at, setAt] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(settle.current), [])

  function show(i: number) {
    setAt(i)
    const el = track.current
    const item = el?.children[i] as HTMLElement | undefined
    if (!el || !item) return
    const left = Math.max(0, fromStart(el, item) - (el.clientWidth - item.offsetWidth) / 2)
    el.scrollTo?.({ left: forward(el) * left, behavior: smooth() })
  }

  // A swipe: the opening most in view once the track has come to rest.
  function onScroll() {
    clearTimeout(settle.current)
    settle.current = setTimeout(() => {
      const el = track.current
      const range = el ? el.scrollWidth - el.clientWidth : 0
      if (!el || range <= 0) return
      setAt(Math.min(openings.length - 1, Math.max(0, Math.round((scrolled(el) / range) * (openings.length - 1)))))
    }, 80)
  }

  const name = (i: number) => `cw-opening-${i}`
  return (
    <Card title={t('openings.heading')} zari>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 break-words text-sm text-foreground-secondary max-md:basis-full">{t('openings.note')}</p>
        <div className="flex items-center gap-2 max-md:w-full">
          {openings.length > 1 && (
            <Segmented ariaLabel={t('openings.heading')} value={String(at)} onChange={v => show(Number(v))} size="sm" wrap="fill" className="min-w-0 flex-1 md:hidden"
              options={openings.map((_, i) => ({ value: String(i), label: t('openings.label', { n: i + 1 }) }))} />
          )}
          <Segmented ariaLabel={t('frame.label')} value={kind} onChange={setKind} size="sm" className="shrink-0"
            options={[
              { value: 'phone', label: <span className="max-md:sr-only">{t('frame.phone')}</span>, icon: Smartphone, title: t('frame.phone') },
              { value: 'computer', label: <span className="max-md:sr-only">{t('frame.computer')}</span>, icon: Monitor, title: t('frame.computer') },
            ]} />
        </div>
      </div>
      <div ref={track} onScroll={onScroll} data-openings-track=""
        className="ecom-scroll-x relative -mx-4 mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:mt-5 md:grid md:grid-cols-2 md:gap-5 md:overflow-visible md:px-0 md:pb-0">
        {openings.map((o, i) => (
          <div key={i} aria-current={i === at ? 'true' : undefined}
            className="flex w-[88%] min-w-0 shrink-0 snap-center flex-col gap-3 rounded-2xl border border-border-default p-4 max-md:rounded-xl max-md:p-3 md:w-auto">
            <DesignFrame src={customPreviewUrl(siteId, tenantSlug, { opening: i }, true)} title={o.name} kind={kind} />
            <div className="min-w-0 flex-1 space-y-1 break-words">
              <p className="text-xs font-medium text-foreground-muted">{t('openings.label', { n: i + 1 })}</p>
              <p id={name(i)} className="font-semibold text-foreground">{o.name}</p>
              <p className="text-sm text-foreground-secondary">{o.idea}</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <a href={customPreviewUrl(siteId, tenantSlug, { opening: i })} target="_blank" rel="noopener noreferrer" className={`${secondaryBtn} max-md:w-full`}>
                {t('openings.see')} <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
              </a>
              <button type="button" onClick={() => onChoose(i)} disabled={busy !== null} className={`${primaryBtn} max-md:hidden`}>
                {busy === i && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('openings.choose')}
              </button>
            </div>
          </div>
        ))}
      </div>
      {problem}
      <StepBar className="md:hidden">
        <button type="button" onClick={() => onChoose(at)} disabled={busy !== null} aria-describedby={name(at)} className={primaryBtn}>
          {busy !== null && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('openings.take')}
        </button>
      </StepBar>
    </Card>
  )
}
