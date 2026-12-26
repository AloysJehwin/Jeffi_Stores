'use client'

import { Fragment, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import ImgWithSkeleton from '@/components/ui/ImgWithSkeleton'
import PriorPriceNote from '@/components/shared/PriorPrice'
import { useCart } from '@/contexts/CartContext'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import {
  PDP_OPTIONS_ID,
  canAddDirectly,
  purchasableNow,
  scrollToId,
  sumPrices,
  type PdpCard,
} from './pdp'
import PackNote, { useCardPrice } from '../PackNote'
import { useAddedAmount } from '../useAddedAmount'
import { useShopperPrices } from '../useShopperPrices'
import { TaxNote } from '@/components/shared/CheckoutTax'

interface FrequentlyBoughtTogetherProps {
  current: PdpCard
  launchDate?: string | Date | null
  discontinueDate?: string | Date | null
  /** The bundle, read on the server (the ProductBundle part); unset, the co-purchases are fetched. */
  others?: PdpCard[]
  /** Replaces the box's own look. */
  className?: string
}

function Thumb({ product, dimmed }: { product: PdpCard; dimmed: boolean }) {
  const img = product.primaryImage
  return (
    <div
      className={`ui-media w-16 h-16 sm:w-20 sm:h-20 shrink-0 rounded-lg border border-border-default bg-surface overflow-hidden transition-opacity ${dimmed ? 'opacity-40' : ''}`}
    >
      {img?.image_url ? (
        <ImgWithSkeleton
          src={img.thumbnail_url || img.image_url}
          alt=""
          blurhash={img.blurhash}
          className="w-full h-full object-contain p-1"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-foreground-muted">
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1}
              d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
            />
          </svg>
        </div>
      )}
    </div>
  )
}

/**
 * "Frequently bought together" from order co-purchases. Only items the cart takes without a variant
 * choice (no variants, in stock) can be ticked and added here; variant products link to their options.
 */
export default function FrequentlyBoughtTogether({
  current,
  launchDate,
  discontinueDate,
  others: given,
  className,
}: FrequentlyBoughtTogetherProps) {
  const [others, setOthers] = useState<PdpCard[]>(given ?? [])
  const [unchecked, setUnchecked] = useState<Set<string>>(() => new Set())
  const [adding, setAdding] = useState(false)
  const { addToCart } = useCart()
  const { showToast } = useToast()
  const { region, flags } = useStoreConfig()
  const gstEnabled = flags.gstEnabled
  const t = useTranslations('storefront.product')
  const tCard = useTranslations('storefront.card')
  const prices = useShopperPrices()
  const cardPrice = useCardPrice()
  const addedAmount = useAddedAmount()

  useEffect(() => {
    if (given) return
    const ctrl = new AbortController()
    fetch(`/api/products/affinity?kind=bought&ids=${encodeURIComponent(current.id)}&limit=3`, { signal: ctrl.signal })
      .then(res => (res.ok ? res.json() : null))
      .then(data => setOthers(Array.isArray(data?.products) ? data.products : []))
      .catch(() => {})
    return () => ctrl.abort()
  }, [current.id, given])

  if (others.length === 0) return null

  const currentAddable = canAddDirectly(current) && purchasableNow(launchDate, discontinueDate, new Date(), region?.timeZone)
  const isAddable = (p: PdpCard) => (p.id === current.id ? currentAddable : canAddDirectly(p))
  const items = [current, ...others]
  const picked = items.filter(p => isAddable(p) && !unchecked.has(p.id))
  const total = sumPrices(picked)
  const showBuyBox = others.some(canAddDirectly)

  function toggle(id: string) {
    setUnchecked(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function addSelected() {
    if (picked.length === 0) return
    setAdding(true)
    let added = 0
    let failure: string | null = null
    // The products that went in by the pack, with how many.
    const packs: { name: string; amount: string }[] = []
    for (const p of picked) {
      try {
        const amount = addedAmount(await addToCart(p.id, 1))
        if (amount) packs.push({ name: p.name, amount })
        added++
      } catch (err) {
        const reason = err instanceof Error && err.message ? err.message : t('bundle.notAdded')
        failure ??= t('bundle.itemFailure', { name: p.name, reason })
      }
    }
    setAdding(false)
    if (!failure && added === 1) showToast(packs.length ? tCard('quickAdd.addedAmount', { amount: packs[0].amount }) : t('actions.added'), 'success')
    else if (!failure) showToast([t('bundle.itemsAdded', { count: added }), ...packs.map(p => t('bundle.itemAmount', p))].join(' '), 'success')
    else showToast(added > 0 ? t('bundle.partlyAdded', { added, total: picked.length, failure }) : failure, 'error')
  }

  return (
    <section
      aria-labelledby="fbt-heading"
      className={className || 'ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6 mb-4'}
    >
      <h2 id="fbt-heading" className="ui-heading text-lg sm:text-xl font-bold text-foreground mb-4">
        {t('bundle.title')}
      </h2>
      <div className="flex flex-col lg:flex-row lg:items-start gap-5 lg:gap-8">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto pb-1 mb-4" aria-hidden="true">
            {items.map((p, i) => (
              <Fragment key={p.id}>
                {i > 0 && <span className="shrink-0 text-lg font-semibold text-foreground-muted">+</span>}
                {p.id === current.id ? (
                  <Thumb product={p} dimmed={isAddable(p) && unchecked.has(p.id)} />
                ) : (
                  <Link href={`/products/${p.slug}`} tabIndex={-1} aria-label={p.name} className="shrink-0">
                    <Thumb product={p} dimmed={isAddable(p) && unchecked.has(p.id)} />
                  </Link>
                )}
              </Fragment>
            ))}
          </div>

          <ul className="space-y-2.5">
            {items.map(p => {
              const isCurrent = p.id === current.id
              const addable = isAddable(p)
              return (
                <li key={p.id} className="flex items-start gap-3 text-sm">
                  {addable ? (
                    <input
                      type="checkbox"
                      checked={!unchecked.has(p.id)}
                      onChange={() => toggle(p.id)}
                      aria-label={t('bundle.include', { name: p.name })}
                      className="mt-0.5 w-4 h-4 shrink-0 accent-primary-600 cursor-pointer"
                    />
                  ) : (
                    <span className="w-4 shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-foreground leading-snug">
                      {isCurrent ? (
                        t.rich('bundle.thisItem', {
                          b: chunks => <span className="font-semibold">{chunks}</span>,
                          name: p.name,
                        })
                      ) : (
                        <Link
                          href={`/products/${p.slug}`}
                          className="hover:text-accent-600 hover:underline underline-offset-2"
                        >
                          {p.name}
                        </Link>
                      )}
                    </p>
                    <div className="flex flex-wrap items-baseline gap-x-2 mt-0.5">
                      <span className="font-semibold text-foreground">
                        {cardPrice(prices.money(p.displayPrice), p)}
                      </span>
                      {p.mrp != null && p.mrp > p.displayPrice && (
                        <span className="text-xs text-foreground-muted line-through">
                          {prices.money(p.mrp)}
                        </span>
                      )}
                      {p.hasVariants ? (
                        isCurrent ? (
                          <button
                            type="button"
                            onClick={() => scrollToId(PDP_OPTIONS_ID, 'center')}
                            className="text-xs font-semibold text-accent-600 dark:text-accent-400 hover:underline"
                          >
                            {t('bundle.chooseAbove')}
                          </button>
                        ) : (
                          <Link
                            href={`/products/${p.slug}`}
                            className="text-xs font-semibold text-accent-600 dark:text-accent-400 hover:underline"
                          >
                            {t('actions.chooseOptions')}
                          </Link>
                        )
                      ) : Number(p.effectiveStock) <= 0 ? (
                        <span className="text-xs font-medium text-red-600 dark:text-red-400">
                          {t('bundle.outOfStock')}
                        </span>
                      ) : !addable ? (
                        <span className="text-xs font-medium text-foreground-muted">{t('bundle.unavailable')}</span>
                      ) : null}
                    </div>
                    <PackNote pack={p.pack} />
                    {p.mrp != null && p.mrp > p.displayPrice && <PriorPriceNote compact prior={p.priorPrice} />}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>

        {showBuyBox && (
          <div className="ui-card lg:w-64 shrink-0 rounded-lg border border-border-default bg-surface p-4">
            <p className="text-sm text-foreground-secondary">
              {t('bundle.total', { count: picked.length })}
            </p>
            <p className="text-2xl font-bold text-primary-600 dark:text-primary-400" aria-live="polite">
              {prices.money(total)}
            </p>
            {gstEnabled && <p className="text-[11px] text-foreground-muted">{t('price.inclTaxes')}</p>}
            <TaxNote className="text-[11px] text-foreground-muted" />
            <button
              type="button"
              onClick={addSelected}
              disabled={adding || picked.length === 0}
              className="ui-btn mt-3 w-full inline-flex items-center justify-center gap-2 bg-primary-600 hover:bg-primary-700 text-white px-4 py-2.5 max-md:py-2 max-md:min-h-control rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {adding && (
                <span
                  className="animate-spin w-4 h-4 border-2 border-current border-t-transparent rounded-full"
                  aria-hidden="true"
                />
              )}
              {adding ? t('actions.adding') : t('bundle.addSelected')}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
