'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Star } from 'lucide-react'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Card, badgeCls } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import { FieldGrid, Row } from './fields'
import type { ShelfStock } from './hooks'
import { ShelfBadges } from './ShelfBadges'
import { round3 } from '@/lib/shared/number-display'
import { GREEN, ORANGE, RED, discountPct, placement, shelfTotals, stockQty, word } from './product-view'

function Figure({ label, value, children, className = '' }: { label: string; value: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs text-foreground-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-xl font-semibold leading-tight tabular-nums text-foreground sm:text-2xl">{value ?? '—'}</dd>
      {children}
    </div>
  )
}

const meta = 'mt-1 text-xs text-foreground-muted'

/** The top of the product's page: its price, its stock and where that lies, what it is. `shelf` only with the shelving scope. */
export function ProductSummary({ p, shelf }: { p: any; shelf?: ShelfStock | null }) {
  const t = useTranslations('admin.commerce')
  const tk = useTranslations('admin.kit')
  const fmt = useStoreFormatters()
  const india = useStoreIsIndia()
  const raw = p.has_variants ? p.variant_min_price : p.base_price
  const price = raw != null ? fmt.money(Number(raw)) : null
  const mrp = Number(p.mrp) > 0 ? fmt.money(Number(p.mrp)) : null
  const pct = discountPct(p)
  const qty = stockQty(p)
  const tone = qty === 0 ? RED : p.stock_status === 'Low Stock' ? ORANGE : GREEN
  const stockLine = [word(t, 'stock', p.stock_status), p.has_variants ? t('products.view.overview.listedOnline', { qty: fmt.number(Number(p.variant_stock_total || 0)) }) : '']
  const rows = shelf?.state === 'ready' ? shelf.rows : []
  const places = shelfTotals(rows)
  const placed = round3(places.reduce((n, r) => n + r.quantity, 0))
  const { waiting, over } = placement(p, rows)
  const placedLine = [
    over ? t('shelvingParts.placement.overStock', { amount: fmt.number(over) }) : '',
    waiting ? t('products.view.overview.notPlaced', { qty: fmt.number(waiting) }) : '',
  ].filter(Boolean)
  const what = !!(p.categories?.name || p.brands?.name || p.condition)
  const flags = !!(p.is_featured || p.fragile || p.hazardous || p.flammable)
  return (
    <Card>
      <dl className={`grid grid-cols-2 gap-x-6 gap-y-4 ${shelf ? 'sm:grid-cols-3' : ''}`}>
        <Figure label={t('products.view.fields.sellingPrice')} value={price && p.has_variants ? t('products.abroad.fromPrice', { price }) : price}>
          {mrp && (
            <dd className={meta}>
              {india ? t('products.view.overview.mrp', { price: mrp }) : t('products.view.overview.listPrice', { price: mrp })}
              {pct > 0 && (
                <>
                  {' · '}
                  <span className={`font-medium ${GREEN}`}>{t('products.view.pctOff', { pct })}</span>
                </>
              )}
            </dd>
          )}
          {india && !p.has_variants && p.price_ex_gst != null && <dd className={meta}>{t('products.view.overview.exGst', { price: fmt.money(Number(p.price_ex_gst)) })}</dd>}
        </Figure>
        <Figure label={t('products.detail.inventoryStock')} value={<span className={tone}>{fmt.number(qty)}</span>}>
          {stockLine.some(Boolean) && <dd className={meta}>{stockLine.filter(Boolean).join(' · ')}</dd>}
        </Figure>
        {shelf && (
          <Figure
            label={t('products.view.overview.shelves')}
            value={shelf.state === 'loading' ? <Sk className="my-1 h-6 w-12" /> : shelf.state === 'ready' ? fmt.number(placed) : null}
            className="col-span-2 sm:col-span-1"
          >
            {shelf.state === 'failed' && <dd className={meta}>{tk('states.couldNotLoad')}</dd>}
            {shelf.state === 'ready' && (qty > 0 || placed > 0) && (
              <dd className={`mt-1 text-xs ${placedLine.length ? ORANGE : GREEN}`}>
                {placedLine.join(' · ') || t('products.view.overview.allPlaced')}
              </dd>
            )}
            {places.length > 0 && (
              <dd className="mt-2">
                <ShelfBadges rows={places} />
              </dd>
            )}
          </Figure>
        )}
      </dl>
      {(what || flags) && (
        <div className="mt-4 space-y-3 border-t border-border-default pt-4">
          {what && (
            <FieldGrid>
              <Row label={t('products.view.fields.category')} value={p.categories?.name} />
              <Row label={t('products.view.fields.brand')} value={p.brands?.name} />
              <Row label={t('products.view.fields.condition')} value={word(t, 'lifecycle', p.condition)} />
            </FieldGrid>
          )}
          {flags && (
            <div className="flex flex-wrap items-center gap-1.5">
              {p.is_featured && (
                <span className={`${badgeCls('amber')} inline-flex items-center gap-1`}>
                  <Star aria-hidden className="h-3 w-3 fill-current" /> {t('products.view.featuredBadge')}
                </span>
              )}
              <ProductWarningBadges fragile={p.fragile} hazardous={p.hazardous} flammable={p.flammable} />
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
