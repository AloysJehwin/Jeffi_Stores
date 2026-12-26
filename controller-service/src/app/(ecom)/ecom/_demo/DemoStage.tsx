'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import clsx from 'clsx'
import { Play, Pause } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { BrowserFrame } from '@controller/app/(ecom)/ecom/BrowserFrame'
import { DemoProvider, useDemo } from './store'
import StorefrontSurface from './StorefrontSurface'
import AdminSurface from './AdminSurface'
import { scrolled } from '@/lib/shared/reading-direction'

function SurfaceFade({ surfaceKey, reduced, children }: { surfaceKey: string; reduced: boolean; children: ReactNode }) {
  if (reduced) {
    return (
      <div key={surfaceKey} className="h-full">
        {children}
      </div>
    )
  }
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={surfaceKey}
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -24 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        className="h-full"
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

function FlowTabs() {
  const t = useTranslations('controller.ecom')
  const { flow, flows, isPlaying, actions } = useDemo()
  const rowRef = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  // Fade the end edge while chips are hidden past it, so narrow screens see the row scrolls.
  useEffect(() => {
    const el = rowRef.current
    if (!el) return
    const update = () => setMore(scrolled(el) + el.clientWidth < el.scrollWidth - 4)
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    ro?.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      ro?.disconnect()
    }
  }, [])
  return (
    <div className="flex items-center gap-3 h-14">
      <div className="relative min-w-0 flex-1">
        <div ref={rowRef} className="flex gap-2 overflow-x-auto pb-1">
          {flows.map(f => {
            const active = f.id === flow
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => actions.setFlow(f.id)}
                aria-current={active ? 'true' : undefined}
                className={clsx(
                  'shrink-0 whitespace-nowrap rounded-full px-4 py-2 min-h-control md:min-h-0 text-sm font-semibold transition-colors',
                  active ? 'ecom-accent-bg text-white' : 'org-sand org-sand-hover text-foreground'
                )}
              >
                {/* i18n-keys: controller.ecom.demo.flows.* */}
                {t(`demo.flows.${f.id}.title`)}
              </button>
            )
          })}
        </div>
        <div
          aria-hidden
          className={clsx('pointer-events-none absolute inset-y-0 end-0 w-12 transition-opacity', more ? 'opacity-100' : 'opacity-0')}
          style={{ background: 'linear-gradient(calc(180deg + 90deg * var(--forward, 1)), var(--color-surface), transparent)' }}
        />
      </div>
      <button
        type="button"
        onClick={isPlaying ? actions.pause : actions.play}
        aria-label={isPlaying ? t('demo.controls.pause') : t('demo.controls.play')}
        className="shrink-0 flex items-center justify-center w-control h-control md:w-10 md:h-10 rounded-full org-sand org-sand-hover ecom-accent-text"
      >
        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ms-0.5" />}
      </button>
    </div>
  )
}

// Dots on a hairline; always 4 slots so 3-chapter flows don't change the row width or height.
function Stepper() {
  const t = useTranslations('controller.ecom')
  const { chapter, chapters, flow, actions } = useDemo()
  const steps = chapters.filter(c => c.flow === flow)
  const activePos = steps.findIndex(c => c.id === chapter.id)
  const slots = Array.from({ length: 4 }, (_, i) => steps[i] ?? null)
  return (
    <div className="grid grid-cols-4 h-[4.5rem] sm:h-16 items-start">
      {slots.map((c, i) => {
        if (!c) return <div key={`empty-${i}`} />
        const globalIndex = chapters.findIndex(x => x.id === c.id)
        const active = i === activePos
        const done = i < activePos
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => actions.goToChapter(globalIndex)}
            className="group text-start min-w-0 min-h-11 md:min-h-0"
          >
            <div className="relative h-4 flex items-center">
              <span className="absolute inset-x-0 h-px bg-border-secondary" />
              <span
                className={clsx(
                  'relative w-4 h-4 rounded-full border-2 transition-colors',
                  active || done ? 'ecom-accent-bg ecom-accent-border' : 'bg-surface border-border-secondary group-hover:border-foreground-muted'
                )}
              />
            </div>
            <div
              className={clsx(
                'mt-2 text-xs break-words pe-1 sm:text-sm sm:truncate sm:pe-3',
                active ? 'font-bold text-foreground' : 'text-foreground-muted'
              )}
            >
              {/* i18n-keys: controller.ecom.demo.chapters.* */}
              {t(`demo.chapters.${c.id}.title`)}
            </div>
          </button>
        )
      })}
    </div>
  )
}

function StageInner() {
  const t = useTranslations('controller.ecom')
  const { chapter, reducedMotion } = useDemo()

  const isStorefront = chapter.surface === 'storefront'
  const title = t(`demo.chapters.${chapter.id}.title`)
  const caption = isStorefront ? 'novastore.jeffistores.in' : t('demo.controls.adminCaption', { title })

  return (
    <div className="w-full flex flex-col">
      <FlowTabs />

      <BrowserFrame alt={title} caption={caption} className="w-full relative mt-2">
        <div className="h-[560px] lg:h-[620px] overflow-hidden">
          <SurfaceFade surfaceKey={chapter.surface} reduced={reducedMotion}>
            {isStorefront ? <StorefrontSurface /> : <AdminSurface />}
          </SurfaceFade>
        </div>
      </BrowserFrame>

      <div className="mt-6">
        <Stepper />
      </div>
      <p className="mt-1 min-h-[2.5rem] text-sm text-foreground-secondary break-words sm:mt-0 sm:h-6 sm:min-h-0 sm:text-base sm:truncate">
        <span className="font-semibold text-foreground">{title}</span> — {t(`demo.chapters.${chapter.id}.blurb`)}
      </p>
    </div>
  )
}

export default function DemoStage({ initialChapter }: { initialChapter?: number }) {
  return (
    <DemoProvider initialChapter={initialChapter}>
      <StageInner />
    </DemoProvider>
  )
}
