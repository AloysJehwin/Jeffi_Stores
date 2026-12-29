'use client'

import { Monitor, Undo2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { CodeNode } from '@jeffi/site-blocks'
import type { Breakpoint } from '@jeffi/site-blocks/design'
import { SLIDE_ASPECTS, aspectOf, isSlide, slideLayers } from '@/lib/site/code/slide'

// The section as a slide: a fixed-shape frame from Tablet up whose layers are placed in % and whose words scale with
// it, stacked in reading order on phones. For a slide, its shape and the way back; for another code section, the way in.
// i18n-keys: ui.siteEditor.slide.aspects.*
// i18n-keys: ui.siteEditor.breakpoints.*
const ASPECT_KEYS: Record<string, string> = { '16:9': 'wide', '4:3': 'classic', '21:9': 'banner', '1:1': 'square', '3:4': 'tall' }

export interface SlidePanelProps {
  /** The code section's tree (its root is the slide frame, or a flow section that could become one). */
  tree: CodeNode
  bp: Breakpoint
  canWrite: boolean
  onAspect: (aspect: string) => void
  /** Back to a normal section: layers into the flow, frame classes dropped. */
  onFlow: () => void
  /** A normal code section made a slide (the shell measures its elements and passes them to makeSlideOps). */
  onMake: () => void
}

export default function SlidePanel({ tree, bp, canWrite, onAspect, onFlow, onMake }: SlidePanelProps) {
  const t = useTranslations('ui.siteEditor')
  const btn = 'inline-flex items-center gap-1 rounded-md border border-border-default px-2 h-7 max-md:h-control text-xs text-foreground-secondary hover:text-foreground disabled:opacity-40'
  if (!isSlide(tree)) {
    return (
      <section className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('slide.title')}</p>
        <p className="text-[11px] text-foreground-muted">{t('slide.intro')}</p>
        {canWrite && (
          <button type="button" className={btn} onClick={onMake}>
            <Monitor className="h-3.5 w-3.5" /> {t('slide.make')}
          </button>
        )}
      </section>
    )
  }
  const aspect = aspectOf(tree)
  const layers = slideLayers(tree).length
  return (
    <section className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('slide.title')}</p>
      <p className="text-[11px] text-foreground-muted">
        {t('slide.layerCount', { count: layers })} {bp === 'base' ? t('slide.phoneStacked') : t('slide.keepsShape', { screen: t(`breakpoints.${bp}`) })} {t('slide.drag')}
      </p>
      <div role="group" aria-label={t('slide.shape')} className="flex flex-wrap gap-1.5">
        {SLIDE_ASPECTS.map(a => (
          <button
            key={a.id}
            type="button"
            aria-pressed={aspect === a.id}
            disabled={!canWrite}
            className={`${btn} ${aspect === a.id ? 'border-accent-500 text-foreground' : ''}`}
            onClick={() => aspect !== a.id && onAspect(a.id)}
          >
            {Object.hasOwn(ASPECT_KEYS, a.id) ? t(`slide.aspects.${ASPECT_KEYS[a.id]}`) : a.label}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-foreground-muted">{t('slide.phones')}</p>
      {canWrite && (
        <button type="button" className={btn} onClick={onFlow}>
          <Undo2 className="h-3.5 w-3.5" /> {t('slide.back')}
        </button>
      )}
    </section>
  )
}
