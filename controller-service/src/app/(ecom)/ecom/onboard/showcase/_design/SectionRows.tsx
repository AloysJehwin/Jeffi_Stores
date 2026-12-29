'use client'

import { useLocale, useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp, Eye, EyeOff, Shuffle } from 'lucide-react'
import { KEPT_KINDS, type SectionKind } from '@/lib/site/themes/showcase/types'
import type { DesignSectionState, ShowcaseDesignAction } from '@/lib/site/themes/showcase/state'
import { focusRing } from '../../../_ui'

// The page's sections in order: another version of one, hide or show it, move it up or down (no dragging needed).
// The header stays first and the footer last; the header, the opening and the contact section are never hidden.

const FIXED: readonly SectionKind[] = ['header', 'footer']
const icon = `inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground-secondary ecom-hover hover:text-foreground disabled:opacity-30 max-md:h-control max-md:w-control ${focusRing}`

export type SectionAction = Extract<ShowcaseDesignAction, { action: 'section' | 'hide' | 'show' | 'move' }>

export default function SectionRows({
  sections,
  busy,
  picked,
  onPick,
  onAct,
}: {
  sections: DesignSectionState[]
  busy: boolean
  picked: string | null
  onPick: (block: string) => void
  onAct: (a: SectionAction) => void
}) {
  const t = useTranslations('controller.ecom')
  // The versions' labels are English: another language shows the section's name alone.
  const english = useLocale().startsWith('en')
  return (
    <ol className="divide-y divide-border-default">
      {sections.map((s, i) => {
        // i18n-keys: controller.ecom.showcase.design.kinds.*
        const name = t(`showcase.design.kinds.${s.kind}`)
        const before = sections[i - 1]
        const after = sections[i + 1]
        const moves = !FIXED.includes(s.kind)
        return (
          <li key={s.kind} className="flex items-center gap-1 py-2">
            <button
              type="button"
              onClick={() => onPick(s.block)}
              aria-current={picked === s.block ? 'true' : undefined}
              className={`min-w-0 flex-1 rounded-lg px-1 py-1 text-start max-md:min-h-control ${focusRing} ${s.hidden ? 'opacity-60' : ''}`}
            >
              <span className="block text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{name}</span>
              {(s.hidden || english) && <span className="block text-xs text-foreground-secondary [overflow-wrap:anywhere]">{s.hidden ? t('showcase.design.hidden') : s.label}</span>}
            </button>
            {s.others > 0 && !s.hidden && (
              <button type="button" className={icon} disabled={busy} onClick={() => onAct({ action: 'section', kind: s.kind, version: 'next' })} aria-label={t('showcase.design.anotherOf', { section: name })} title={t('showcase.design.another')}>
                <Shuffle className="h-4 w-4" />
              </button>
            )}
            {!KEPT_KINDS.includes(s.kind) && (
              <button type="button" className={icon} disabled={busy} onClick={() => onAct({ action: s.hidden ? 'show' : 'hide', kind: s.kind })} aria-label={t(s.hidden ? 'showcase.design.show' : 'showcase.design.hide', { section: name })} title={t(s.hidden ? 'showcase.design.show' : 'showcase.design.hide', { section: name })}>
                {s.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            )}
            {moves && (
              <>
                <button type="button" className={icon} disabled={busy || !before || FIXED.includes(before.kind)} onClick={() => onAct({ action: 'move', kind: s.kind, by: -1 })} aria-label={t('showcase.design.up', { section: name })} title={t('showcase.design.up', { section: name })}>
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" className={icon} disabled={busy || !after || FIXED.includes(after.kind)} onClick={() => onAct({ action: 'move', kind: s.kind, by: 1 })} aria-label={t('showcase.design.down', { section: name })} title={t('showcase.design.down', { section: name })}>
                  <ArrowDown className="h-4 w-4" />
                </button>
              </>
            )}
          </li>
        )
      })}
    </ol>
  )
}
