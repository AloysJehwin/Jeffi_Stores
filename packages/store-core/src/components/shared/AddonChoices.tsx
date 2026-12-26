'use client'

import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { addonQuantity, coverText, type PricedOffer } from '@/lib/catalog/product-addons-shared'
import {
  ADDON_CHECK_CLS,
  ADDON_LEGEND_CLS,
  ADDON_LIST_CLS,
  ADDON_NOTE_CLS,
  ADDON_PRICE_CLS,
  ADDON_ROW_CLS,
  addonCardCls,
  addonChipCls,
  type AddonLayout,
  type AddonShow,
} from './addon-choice-styles'


/** Paid services and warranty plans for one chosen variant, ticked to go with the item. */
export default function AddonChoices({
  offers,
  selected,
  onToggle,
  quantity,
  measured = false,
  layout = 'cards',
  show = 'all',
  total: showTotal = true,
  className,
}: {
  offers: PricedOffer[]
  selected: string[]
  onToggle: (id: string) => void
  quantity: number
  /** Length / weight lines: a per-unit add-on is charged once. */
  measured?: boolean
  layout?: AddonLayout
  show?: AddonShow
  total?: boolean
  className?: string
}) {
  const t = useTranslations('storefront.product.addons')
  const fmt = useStoreFormatters()
  const shown = show === 'all' ? offers : offers.filter(o => o.kind === show)
  if (shown.length === 0) return null
  const groups = [
    { kind: 'service', title: t('services'), items: shown.filter(o => o.kind === 'service') },
    { kind: 'warranty', title: t('warranty'), items: shown.filter(o => o.kind === 'warranty') },
  ].filter(g => g.items.length > 0)
  const total = shown
    .filter(o => selected.includes(o.id))
    .reduce((sum, o) => sum + o.charged_price * addonQuantity(o.per_unit, quantity, measured ? 'measure' : 'unit'), 0)
  const cover = (o: PricedOffer) => {
    const c = o.kind === 'warranty' ? coverText(t, o.duration_months) : null
    return c ? (o.cover_type === 'guarantee' ? t('guaranteeFor', { cover: c }) : t('warrantyFor', { cover: c })) : null
  }
  const per = (o: PricedOffer) => (o.per_unit && !measured ? t('perUnit') : t('perOrderLine'))
  return (
    <div className={`space-y-4${className ? ` ${className}` : ''}`} data-testid="pdp-addons" data-layout={layout}>
      {groups.map(g => (
        <fieldset key={g.kind}>
          <legend className={ADDON_LEGEND_CLS}>{g.title}</legend>
          {layout === 'chips' ? (
            <div className="flex flex-wrap gap-2">
              {g.items.map(o => {
                const on = selected.includes(o.id)
                return (
                  // phone-controls: keep (addonChipCls is min-h-11, 44 at every size)
                  <button key={o.id} type="button" aria-pressed={on} title={o.description ?? undefined} onClick={() => onToggle(o.id)} className={addonChipCls(on)}>
                    <span><bdi>{o.name}</bdi></span>
                    <span className={on ? 'opacity-90' : 'text-foreground'}>+{fmt.money(o.charged_price)}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className={layout === 'list' ? ADDON_LIST_CLS : 'space-y-2'}>
              {g.items.map(o => {
                const on = selected.includes(o.id)
                const c = cover(o)
                return (
                  <label key={o.id} className={layout === 'list' ? ADDON_ROW_CLS : addonCardCls(on)}>
                    <input type="checkbox" className={ADDON_CHECK_CLS} checked={on} onChange={() => onToggle(o.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 text-sm font-medium text-foreground">
                          <bdi>{o.name}</bdi>
                          {c && <span className={`ms-1 ${ADDON_NOTE_CLS}`}>{c}</span>}
                        </span>
                        <span className={ADDON_PRICE_CLS}>
                          +{fmt.money(o.charged_price)}
                          <span className={`ms-1 ${ADDON_NOTE_CLS}`}>{per(o)}</span>
                        </span>
                      </span>
                      {o.description && <span className="mt-0.5 block text-xs text-foreground-muted"><bdi>{o.description}</bdi></span>}
                    </span>
                  </label>
                )
              })}
            </div>
          )}
        </fieldset>
      ))}
      {showTotal && total > 0 && <p className="text-sm text-foreground-secondary">{t('addedTotal', { amount: fmt.money(Math.round(total * 100) / 100) })}</p>}
    </div>
  )
}
