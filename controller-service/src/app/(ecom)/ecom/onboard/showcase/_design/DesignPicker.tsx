'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import type { DesignChoice, ShowcaseDesignState } from '@/lib/site/themes/showcase/state'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import { ChoiceCards, focusRing } from '../../../_ui'

// The worn look's colour sets and the designs to try on the page. A colour set is taken at once (no AI, undone the
// same way); a design is first only tried in the preview, and the page takes it with "Use this design".

/** A design's name as the owner reads it: their own paid design as such, with its day when they have several. */
export function useDesignName(): (d: DesignChoice) => string {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const zone = useStoreZone()
  return d => (!d.own ? d.name : d.own.at ? t('showcase.design.ownOf', { date: formatDate(d.own.at, locale, { day: 'numeric', month: 'short', year: 'numeric' }, zone) }) : t('showcase.design.own'))
}

export default function DesignPicker({
  state,
  trying,
  busy,
  onTry,
  onColours,
}: {
  state: ShowcaseDesignState
  trying: string | null
  busy: boolean
  onTry: (id: string | null) => void
  onColours: (id: string) => void
}) {
  const t = useTranslations('controller.ecom')
  const nameOf = useDesignName()
  const worn = state.design
  return (
    <div className="space-y-6">
      {state.colours.length > 1 && (
        <section aria-labelledby="design-colours">
          <h3 id="design-colours" className="text-sm font-semibold text-foreground">
            {t('showcase.design.colours')}
          </h3>
          <div role="radiogroup" aria-labelledby="design-colours" className="mt-2 flex flex-wrap gap-2">
            {state.colours.map(c => {
              const on = worn?.colours === c.id
              return (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={busy || !!trying}
                  onClick={() => !on && onColours(c.id)}
                  aria-label={t('showcase.design.colourSet', { name: c.name })}
                  title={c.name}
                  className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors disabled:opacity-50 max-md:h-control max-md:w-control ${on ? 'border-[var(--sel-bg)] shadow-[0_0_0_1px_var(--sel-bg)]' : 'border-border-default hover:border-foreground-muted'} ${focusRing}`}
                >
                  <span aria-hidden className="h-7 w-7 rounded-full max-md:h-6 max-md:w-6" style={{ background: `linear-gradient(135deg, ${c.primary} 50%, ${c.accent} 50%)` }} />
                </button>
              )
            })}
          </div>
        </section>
      )}
      <section aria-labelledby="design-list">
        <h3 id="design-list" className="text-sm font-semibold text-foreground">
          {t('showcase.design.designs')}
        </h3>
        <p className="mt-1 text-xs text-foreground-secondary">{t('showcase.design.designsHint')}</p>
        <ChoiceCards
          className="mt-3"
          columns="grid-cols-2"
          cardClassName="p-3"
          mark="bottom"
          ariaLabel={t('showcase.design.designs')}
          value={trying ?? worn?.id ?? null}
          onChange={id => onTry(id === worn?.id ? null : id)}
          options={state.designs.map(d => ({
            value: d.id,
            label: <span className="break-words">{nameOf(d)}</span>,
            description: d.id === worn?.id ? t('showcase.design.worn') : d.fits ? null : t('showcase.design.fitsLess'),
            disabled: busy,
          }))}
        />
      </section>
    </div>
  )
}
