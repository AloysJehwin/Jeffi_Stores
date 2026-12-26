'use client'

import { useState, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import Link from '@/components/i18n/LocaleLink'
import Popover from '@/components/ui/Popover'
import PriorPriceNote from '@/components/shared/PriorPrice'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import PackNote, { useCardPrice } from './PackNote'

interface CompareProduct {
  id: string
  name: string
  slug: string
  price: number
  hasVariants?: boolean
  /** The pack `price` is for, where only packs can be bought. */
  pack?: SoldPack | null
  mrp: number | null
  /** The 30-day prior price on the price's basis (rule 4(13)). */
  prior?: ShownPrior | null
  image: string | null
  brandName: string | null
  categoryId: string | null
}

interface PdpCompareSectionProps {
  currentProduct: CompareProduct
  relatedProducts: CompareProduct[]
}

const SPEC_KEYS: { label: string; key: keyof CompareProduct | ((p: any) => string | null) }[] = [
  { label: 'Brand', key: 'brandName' },
]

// Compact spec rows from raw product data passed as extraData
function extraSpecRows(t: ReturnType<typeof useTranslations>): { id: string; label: string; key: (p: any) => string | null }[] {
  return [
    { id: 'material', label: t('product.specs.labels.material'), key: p => p.material ?? null },
    { id: 'finish', label: t('product.specs.labels.finish'), key: p => p.finish ?? null },
    { id: 'variant', label: t('product.options.variant'), key: p => p.variant_type ?? null },
    { id: 'condition', label: t('product.specs.labels.condition'), key: p => p.condition ?? null },
    { id: 'color', label: t('product.specs.labels.color'), key: p => p.color ?? null },
    { id: 'weight', label: t('compare.specs.weight'), key: p => (p.weight != null ? `${p.weight} ${p.weight_unit ?? 'kg'}` : null) },
    { id: 'netWeight', label: t('compare.specs.netWeight'), key: p => (p.net_weight_grams != null ? `${p.net_weight_grams} g` : null) },
    { id: 'volume', label: t('product.specs.labels.volume'), key: p => (p.volume_ml != null ? `${p.volume_ml} ml` : null) },
    { id: 'origin', label: t('compare.specs.origin'), key: p => p.country_of_origin ?? null },
    {
      id: 'warranty',
      label: t('product.specs.labels.warranty'),
      key: p => {
        if (p.warranty_months == null) return null
        const span = t('product.specs.months', { count: Number(p.warranty_months) })
        return p.warranty_type ? t('product.specs.withType', { span, type: p.warranty_type }) : span
      },
    },
    { id: 'compliance', label: t('product.specs.labels.compliance'), key: p => p.compliance_standard ?? null },
    { id: 'safetyRating', label: t('compare.specs.safetyRating'), key: p => p.safety_rating ?? null },
    { id: 'certifications', label: t('product.specs.labels.certifications'), key: p => (p.certifications as string[] | null)?.join(', ') || null },
    {
      id: 'hazards',
      label: t('compare.specs.hazards'),
      key: p =>
        [
          p.fragile && t('product.specs.flags.fragile'),
          p.hazardous && t('product.specs.flags.hazardous'),
          p.flammable && t('product.specs.flags.flammable'),
        ].filter(Boolean).join(', ') || null,
    },
    { id: 'hsnCode', label: t('compare.specs.hsnCode'), key: p => p.hsn_code ?? null },
    { id: 'gst', label: 'GST', key: p => (p.gst_percentage != null ? `${parseFloat(String(p.gst_percentage))}%` : null) },
  ]
}

interface FullProduct extends CompareProduct {
  material?: string | null
  finish?: string | null
  variant_type?: string | null
  condition?: string | null
  color?: string | null
  weight?: number | null
  weight_unit?: string | null
  net_weight_grams?: number | null
  volume_ml?: number | null
  country_of_origin?: string | null
  warranty_months?: number | null
  warranty_type?: string | null
  compliance_standard?: string | null
  safety_rating?: string | null
  certifications?: string[] | null
  fragile?: boolean | null
  hazardous?: boolean | null
  flammable?: boolean | null
  hsn_code?: string | null
  gst_percentage?: number | string | null
}

interface PdpCompareSectionFullProps {
  currentProduct: FullProduct
  relatedProducts: FullProduct[]
  // Off where the app has no /compare page (the business portal).
  fullComparison?: boolean
}

export default function PdpCompareSection({ currentProduct, relatedProducts, fullComparison = true }: PdpCompareSectionFullProps) {
  const t = useTranslations('storefront')
  const prices = useShopperPrices()
  const cardPrice = useCardPrice()
  // GST rates and HSN codes are Indian, so stores abroad leave those rows out.
  const india = useStoreConfig().region?.isIndia !== false
  // Start with current product + up to 2 related products
  const initialSlots: FullProduct[] = [currentProduct, ...relatedProducts.slice(0, 2)]
  const [slots, setSlots] = useState<FullProduct[]>(initialSlots)

  const compareUrl = `/compare?ids=${slots.map(p => p.id).join(',')}`

  // Build spec rows — only show rows where at least one product has data
  const specRows = extraSpecRows(t).filter(row => (india || !['gst', 'hsnCode'].includes(row.id)) && slots.some(p => row.key(p) != null))

  function swap(slotIdx: number, replacement: FullProduct) {
    setSlots(prev => prev.map((p, i) => (i === slotIdx ? replacement : p)))
  }

  // Available swaps for each non-current slot
  const allOptions = [currentProduct, ...relatedProducts]

  return (
    <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-8 mb-8 max-md:mb-4">
      <div className="flex items-center justify-between mb-5">
        <h2 className="ui-heading text-xl font-bold text-foreground">{t('compare.similarTitle')}</h2>
        {fullComparison && (
        <Link
          href={compareUrl}
          className="min-h-11 -my-3 text-sm text-accent-500 hover:text-accent-600 font-medium flex items-center gap-1.5 group"
        >
          {t('compare.fullComparison')}
          <svg
            className="w-4 h-4 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5 transition-transform"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </Link>
        )}
      </div>

      <div className="overflow-x-auto -mx-2 px-2">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr>
              {/* Label col */}
              <td className="w-24 sm:w-28" />
              {slots.map((p, i) => {
                const isCurrent = i === 0
                const discount = p.mrp && p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0

                return (
                  <td
                    key={p.id}
                    className="pb-4 px-2 align-top text-center"
                    style={{ width: `${Math.floor(80 / slots.length)}%` }}
                  >
                    {/* Image */}
                    <div
                      className={`ui-media mx-auto mb-2 w-16 h-16 rounded-lg border overflow-hidden bg-surface-secondary ${isCurrent ? 'border-accent-400 ring-2 ring-accent-200 dark:ring-accent-800' : 'border-border-default'}`}
                    >
                      {p.image ? (
                        <img src={p.image} alt={p.name} className="w-full h-full object-contain p-1" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <svg
                            className="w-6 h-6 text-foreground-muted"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor" aria-hidden="true">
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

                    {/* Name */}
                    {isCurrent ? (
                      <p className="min-h-11 text-xs font-semibold text-foreground line-clamp-2 leading-snug mb-1">{p.name}</p>
                    ) : (
                      <Link
                        href={`/products/${p.slug}`}
                        className="min-h-11 text-xs font-semibold text-foreground hover:text-accent-500 line-clamp-2 leading-snug mb-1 block"
                      >
                        {p.name}
                      </Link>
                    )}

                    {/* Price */}
                    <div className="mb-1">
                      <span className="text-sm font-bold text-primary-600 dark:text-primary-400">
                        {cardPrice(prices.money(p.price), p)}
                      </span>
                      {discount > 0 && (
                        <span className="ms-1 text-[10px] text-green-700 dark:text-green-400 font-semibold">{t('listing.percentOff', { percent: discount })}</span>
                      )}
                      <PackNote pack={p.pack} />
                      {discount > 0 && <PriorPriceNote compact prior={p.prior} />}
                    </div>

                    {/* Current badge or swap control */}
                    {isCurrent ? (
                      <span className="ui-badge inline-block text-[10px] font-semibold text-accent-600 bg-accent-50 dark:bg-accent-900/20 px-2 py-0.5 rounded-full">
                        {t('compare.viewing')}
                      </span>
                    ) : (
                      <SwapSelect
                        current={p}
                        options={allOptions.filter(o => !slots.some((s, si) => si !== i && s.id === o.id))}
                        onSwap={replacement => swap(i, replacement)}
                      />
                    )}
                  </td>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {/* Brand row always shown */}
            <tr className="border-t border-border-default">
              <td className="py-2.5 pe-3 text-xs font-semibold text-foreground-muted uppercase tracking-wide whitespace-nowrap">
                {t('product.specs.labels.brand')}
              </td>
              {slots.map((p, i) => {
                const base = slots[0].brandName
                const isDiff = i > 0 && p.brandName !== base
                return (
                  <td
                    key={p.id}
                    className={`py-2.5 px-2 text-xs text-center font-medium ${isDiff ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'}`}
                  >
                    {p.brandName ?? <span className="text-foreground-muted">—</span>}
                  </td>
                )
              })}
            </tr>
            {specRows.map(row => {
              const values = slots.map(p => row.key(p))
              const base = values[0]
              return (
                <tr key={row.id} className="border-t border-border-default">
                  <td className="py-2.5 pe-3 text-xs font-semibold text-foreground-muted uppercase tracking-wide whitespace-nowrap">
                    {row.label}
                  </td>
                  {slots.map((p, i) => {
                    const val = row.key(p)
                    const isDiff = i > 0 && val !== base
                    return (
                      <td
                        key={p.id}
                        className={`py-2.5 px-2 text-xs text-center ${isDiff ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-foreground'}`}
                      >
                        {val != null ? <bdi>{val}</bdi> : <span className="text-foreground-muted">—</span>}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {fullComparison && (
      <div className="mt-4 text-center">
        <Link
          href={compareUrl}
          className="ui-btn inline-flex min-h-11 max-md:min-h-control items-center gap-2 text-sm font-semibold text-white bg-accent-500 hover:bg-accent-600 px-5 py-2.5 max-md:py-2 rounded-xl transition-colors"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2"
            />
          </svg>
          {t('compare.viewFullComparison')}
        </Link>
      </div>
      )}
    </div>
  )
}

function SwapSelect({
  current,
  options,
  onSwap,
}: {
  current: FullProduct
  options: FullProduct[]
  onSwap: (p: FullProduct) => void
}) {
  const t = useTranslations('storefront')
  const prices = useShopperPrices()
  const cardPrice = useCardPrice()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  return (
    <div ref={ref} className="relative inline-block">
      <button
        onClick={() => setOpen(v => !v)}
        className="inline-flex min-h-11 min-w-11 -my-3.5 items-center justify-center text-xs text-accent-500 hover:text-accent-600 hover:underline font-medium"
      >
        {t('compare.change')}
      </button>
      <Popover open={open} anchor={ref} placement="bottom-start" onDismiss={() => setOpen(false)} className="ui-raised w-56 bg-surface-elevated border border-border-default rounded-xl shadow-2xl overflow-hidden">
          {options.map(o => (
            <button
              key={o.id}
              onMouseDown={() => {
                onSwap(o)
                setOpen(false)
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 max-md:min-h-control hover:bg-surface-secondary transition-colors text-start ${o.id === current.id ? 'bg-accent-50 dark:bg-accent-900/20' : ''}`}
            >
              {o.image ? (
                <img
                  src={o.image}
                  alt=""
                  className="w-7 h-7 rounded border border-border-default object-contain flex-shrink-0 bg-surface-secondary p-0.5"
                />
              ) : (
                <div className="w-7 h-7 rounded border border-border-default bg-surface-secondary flex-shrink-0 flex items-center justify-center">
                  <svg
                    className="w-3.5 h-3.5 text-foreground-muted"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor" aria-hidden="true">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1}
                      d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                    />
                  </svg>
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-foreground line-clamp-2 leading-snug">{o.name}</p>
                <p className="text-[10px] text-foreground-muted">
                  {cardPrice(prices.money(o.price), o)}
                </p>
              </div>
              {o.id === current.id && (
                <svg
                  className="w-3.5 h-3.5 text-accent-500 flex-shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2.5} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              )}
            </button>
          ))}
      </Popover>
    </div>
  )
}
