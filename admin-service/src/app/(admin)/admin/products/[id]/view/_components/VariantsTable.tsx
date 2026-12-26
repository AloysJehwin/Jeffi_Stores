'use client'

import { Fragment } from 'react'
import { useTranslations } from 'next-intl'
import HoverCard from '@/components/ui/HoverCard'
import CopySku from '@/components/ui/CopySku'
import { Card, badgeCls } from '@/components/admin/kit'
import SellingUnits from '@/components/admin/SellingUnits'
import type { Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useUnitWords } from '@/hooks/useUnitWords'
import type { LineUnits, OptionUnits } from '@/lib/catalog/option-units'
import { ImagePlaceholderIcon } from './ProductGallery'
import { ShelfBadges } from './ShelfBadges'
import { ORANGE, RED, pricesDiffer, primaryImage, shelfFor, soldLines, variantSubsShown, type ShelfRow } from './product-view'
import Ltr from '@/components/ui/Ltr'

const th = 'whitespace-nowrap px-4 py-2.5 text-sm font-semibold uppercase tracking-wide text-foreground'
const price = (f: Formatters, v: unknown) => (v ? f.money(Number(v)) : '—')

function StatusToggle({
  active,
  blockedBy,
  canWrite,
  busy,
  onToggle,
}: {
  active: boolean
  blockedBy: 'product' | 'variant' | null
  canWrite: boolean
  busy: boolean
  onToggle: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const shownActive = active && !blockedBy
  const hiddenNote =
    blockedBy === 'product'
      ? active
        ? t('products.view.variants.setActiveProductOff')
        : t('products.view.variants.setInactiveProductOff')
      : blockedBy === 'variant'
        ? active
          ? t('products.view.variants.setActiveVariantOff')
          : t('products.view.variants.setInactiveVariantOff')
        : undefined
  return (
    <div className="inline-flex flex-col items-center gap-0.5">
      <button
        type="button"
        onClick={() => canWrite && !busy && onToggle()}
        disabled={!canWrite || busy}
        title={hiddenNote}
        className={`relative hit-44 max-w-full rounded transition-opacity ${canWrite ? 'hover:opacity-75 cursor-pointer' : 'cursor-default'} ${busy ? 'opacity-50' : ''}`}
      >
        <span className={badgeCls(shownActive ? 'green' : 'muted')}>{shownActive ? tc('status.active') : tc('status.inactive')}</span>
      </button>
      {blockedBy && active && (
        <span className="text-[10px] text-foreground-muted">
          {blockedBy === 'product' ? t('products.view.variants.productInactive') : t('products.view.variants.variantInactive')}
        </span>
      )}
    </div>
  )
}

/** Variant name that lists its sub-variants (price, stock, shelf) on hover. */
function SubVariantHover({ v, subs, shelfStock }: { v: any; subs: any[]; shelfStock: ShelfRow[] }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  return (
    <HoverCard
      trigger={
        <span className="cursor-help">
          {v.variant_name}
          <span className="ms-2 text-xs font-normal text-foreground-muted underline decoration-dotted">{t('products.view.variants.subCount', { count: subs.length })}</span>
        </span>
      }
      align="left"
      side="bottom"
      width="360px"
    >
      <div className="space-y-2 p-3">
        <p className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{v.variant_name}</p>
        <div className="space-y-2 border-t border-border-default pt-2">
          {subs.map((sv: any) => {
            const svShelf = shelfFor(shelfStock, v.id, sv.id)
            const qty = Number(sv.inventory_quantity || 0)
            return (
              <div key={sv.id} className="space-y-1">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-medium text-foreground" title={sv.sub_variant_name}>{sv.sub_variant_name}</span>
                    {sv.sku && (
                      <span className="inline-flex max-w-full items-center gap-1 font-mono text-[10px] text-foreground-muted">
                        <span className="min-w-0 break-all"><Ltr>{sv.sku}</Ltr></span>
                        <CopySku sku={sv.sku} />
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-end">
                    <span className="text-foreground-secondary">{price(f, sv.price)}</span>
                    <span className={`font-medium ${qty === 0 ? 'text-red-600' : qty <= 3 ? 'text-orange-600' : 'text-foreground'}`}>{t('products.view.variants.inv', { qty })}</span>
                    <span className="text-foreground-muted">{t('products.view.variants.listed', { status: sv.stock_status || '—' })}</span>
                  </div>
                </div>
                {svShelf.length > 0 && <ShelfBadges rows={svShelf} small />}
              </div>
            )
          })}
        </div>
      </div>
    </HoverCard>
  )
}

/** Under a number that counts or prices single pieces: what it comes to in the unit the line sells in. */
const InUnit = ({ children }: { children?: string | null | false }) => (children ? <span className="block text-xs font-normal text-foreground-muted">{children}</span> : null)

export interface VariantsTableProps {
  productId: string
  productActive: boolean
  variants: any[]
  /** Which units each line sells in; when they differ, each line says its own. */
  units?: OptionUnits | null
  shelfStock: ShelfRow[]
  canWrite: boolean
  status: { overrides: Record<string, boolean>; busy: string | null; toggle: (rowId: string, url: string, next: boolean) => void }
}

export function VariantsTable({ productId, productActive, variants, units, shelfStock, canWrite, status }: VariantsTableProps) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  // Abroad: one price and a list price, no ex-GST column.
  const india = useStoreIsIndia()
  const priceLabel = india ? t('products.view.variants.priceInclGst') : t('products.abroad.price')
  const listLabel = india ? 'MRP' : t('products.abroad.listPrice')
  const hasVariantShelf = shelfStock.some(r => r.variant_id !== null)
  const isOn = (row: any) => status.overrides[row.id] ?? row.is_active
  const words = useUnitWords()
  const own = !!units && !units.shared
  const unitsLabel = t('products.view.sections.sellingUnits')
  // The pack's price beside each price only when the units above can't say it for all.
  const packPrices = !!units?.shared && pricesDiffer(soldLines(variants))
  const packPrice = (line: LineUnits | undefined, row: any) => {
    const unit = packPrices && line?.units[0]
    return unit && Number(unit.factor) !== 1 && Number(row.price) > 0 && words.price(unit, Number(row.price)).unit
  }
  const inPacks = (line: LineUnits | undefined, stock: number) => (line?.units[0] ? words.packs(line.units[0], stock) : null)
  // i18n-keys: admin.commerce.units.inheritedFrom.*
  const from = (line: LineUnits) => (line.from === 'product' || line.from === 'variant' ? t(`units.inheritedFrom.${line.from}`) : null)
  return (
    <Card title={t('products.view.variants.title', { count: variants.length })} flush>
      <div className="overflow-x-auto border-t border-border-default">
        <table className="table-stack w-full text-sm tabular-nums">
          <thead className="border-b border-border-default bg-surface-secondary">
            <tr>
              <th className={`${th} text-start`}>{t('products.view.variants.image')}</th>
              <th className={`${th} text-start`}>{t('products.view.variants.variant')}</th>
              <th className={`${th} hidden text-start sm:table-cell`}>SKU</th>{/* i18n-ignore */}
              <th className={`${th} hidden text-start xl:table-cell`}>Amazon ASIN</th>{/* i18n-ignore */}
              <th className={`${th} hidden text-start xl:table-cell`}>ISBN</th>{/* i18n-ignore */}
              {own && <th className={`${th} text-start`}>{unitsLabel}</th>}
              <th className={`${th} text-end`}>{priceLabel}</th>
              {india && <th className={`${th} hidden text-end md:table-cell`}>{t('products.view.pricing.exGst')}</th>}
              <th className={`${th} hidden text-end md:table-cell`}>{listLabel}</th>
              <th className={`${th} text-end`}>{t('products.view.variants.inventory')}</th>
              <th className={`${th} hidden text-end xl:table-cell`}>{t('products.view.fields.stockStatus')}</th>
              {hasVariantShelf && <th className={`${th} hidden text-start xl:table-cell`}>{t('products.view.variants.shelf')}</th>}
              <th className={`${th} text-center`}>{t('products.columns.status')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {variants.map((v: any) => {
              const subs = variantSubsShown(v)
              const hasSubs = subs.length > 0
              const vInventory = hasSubs ? Number(v.sub_variant_inventory_total || 0) : Number(v.inventory_quantity || 0)
              const vStockColor = vInventory === 0 ? RED : v.stock_status === 'Low Stock' ? ORANGE : 'text-foreground'
              const vMinPrice = hasSubs ? Number(v.sub_variant_min_price || 0) : Number(v.price || 0)
              const vImg = primaryImage(Array.isArray(v.variant_images) ? v.variant_images : [])
              const vUnits = units?.variants.find(x => x.variantId === v.id)
              return (
                <Fragment key={v.id}>
                  <tr className="transition-colors hover:bg-surface-secondary/50">
                    <td className="px-4 py-3">
                      {vImg ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={vImg.thumbnail_url || vImg.image_url} alt={v.variant_name || ''} className="h-12 w-12 rounded border border-border-default object-cover" />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded border border-dashed border-border-secondary text-foreground-muted">
                          <ImagePlaceholderIcon className="h-5 w-5" strokeWidth={2} />
                        </div>
                      )}
                    </td>
                    <td className="min-w-[9rem] px-4 py-3 font-medium text-foreground">{hasSubs ? <SubVariantHover v={v} subs={subs} shelfStock={shelfStock} /> : v.variant_name}</td>
                    <td data-label="SKU" className="hidden px-4 py-3 font-mono text-xs text-foreground-secondary sm:table-cell">
                      <span className="inline-flex items-center gap-1">
                        {v.sku || '—'}
                        {v.sku && <CopySku sku={v.sku} />}
                      </span>
                    </td>
                    <td className="hidden px-4 py-3 font-mono text-xs text-foreground-muted max-md:!hidden xl:table-cell">
                      {v.asin ? <span title={v.asin_match ? t('products.view.variants.matchedVia', { source: v.asin_match }) : undefined}>{v.asin}</span> : '—'}
                    </td>
                    <td className="hidden px-4 py-3 font-mono text-xs text-foreground-muted max-md:!hidden xl:table-cell">{v.isbn || '—'}</td>
                    {own && vUnits && (
                      <td data-label={unitsLabel} className="min-w-[11rem] px-4 py-3">
                        {vUnits.same ? (
                          <SellingUnits compact units={vUnits.units} price={vMinPrice} from={pricesDiffer(subs)} note={from(vUnits)} />
                        ) : (
                          <span className="text-xs italic text-foreground-muted">{t('products.view.variants.seeSubVariants')}</span>
                        )}
                      </td>
                    )}
                    <td data-label={priceLabel} className="px-4 py-3 text-end text-foreground">
                      {!hasSubs && vMinPrice > 0 ? f.money(vMinPrice) : '—'}
                      {!hasSubs && <InUnit>{packPrice(vUnits, v)}</InUnit>}
                    </td>
                    {india && <td data-label={t('products.view.pricing.exGst')} className="hidden px-4 py-3 text-end text-foreground-secondary md:table-cell">{!hasSubs ? price(f, v.price_ex_gst) : '—'}</td>}
                    <td data-label={listLabel} className="hidden px-4 py-3 text-end text-foreground-secondary md:table-cell">{!hasSubs ? price(f, v.mrp) : '—'}</td>
                    <td data-label={t('products.view.variants.inventory')} className={`px-4 py-3 text-end font-semibold ${vStockColor}`}>
                      {vInventory}
                      {!hasSubs && <InUnit>{inPacks(vUnits, vInventory)}</InUnit>}
                    </td>
                    <td className="hidden px-4 py-3 text-end text-foreground-muted max-md:!hidden xl:table-cell">{v.stock_status || '—'}</td>
                    {hasVariantShelf && (
                      <td data-label={t('products.view.variants.shelf')} className="hidden px-4 py-3 xl:table-cell">
                        {hasSubs ? <span className="text-xs italic text-foreground-muted">{t('products.view.variants.seeSubVariants')}</span> : <ShelfBadges rows={shelfFor(shelfStock, v.id, null)} />}
                      </td>
                    )}
                    <td data-label={t('products.columns.status')} className="px-4 py-3 text-center">
                      <StatusToggle
                        active={isOn(v)}
                        blockedBy={!productActive ? 'product' : null}
                        canWrite={canWrite}
                        busy={status.busy === v.id}
                        onToggle={() => status.toggle(v.id, `/api/admin/products/${productId}/variants/${v.id}`, !isOn(v))}
                      />
                    </td>
                  </tr>
                  {subs.map((sv: any) => {
                    const svInventory = Number(sv.inventory_quantity || 0)
                    const svStockColor = svInventory === 0 ? RED : svInventory <= 3 ? ORANGE : 'text-foreground'
                    const svUnits = vUnits?.subs.find(x => x.subVariantId === sv.id)
                    return (
                      <tr key={sv.id} className="bg-surface-secondary/30 transition-colors hover:bg-surface-secondary/50">
                        <td className="px-4 py-2" />
                        <td className="px-4 py-2 ps-10 text-sm text-foreground-secondary">↳ {sv.sub_variant_name}</td>
                        <td data-label="SKU" className="hidden px-4 py-2 font-mono text-xs text-foreground-muted sm:table-cell">
                          <span className="inline-flex items-center gap-1">
                            {sv.sku || '—'}
                            {sv.sku && <CopySku sku={sv.sku} />}
                          </span>
                        </td>
                        <td className="hidden px-4 py-2 xl:table-cell" />
                        <td className="hidden px-4 py-2 xl:table-cell" />
                        {own && (
                          <td data-label={unitsLabel} className="min-w-[11rem] px-4 py-2">
                            {!vUnits?.same && svUnits && <SellingUnits compact units={svUnits.units} price={sv.price} note={from(svUnits)} />}
                          </td>
                        )}
                        <td data-label={priceLabel} className="px-4 py-2 text-end text-sm text-foreground">
                          {price(f, sv.price)}
                          <InUnit>{packPrice(svUnits, sv)}</InUnit>
                        </td>
                        {india && <td data-label={t('products.view.pricing.exGst')} className="hidden px-4 py-2 text-end text-sm text-foreground-secondary md:table-cell">{price(f, sv.price_ex_gst)}</td>}
                        <td data-label={listLabel} className="hidden px-4 py-2 text-end text-sm text-foreground-secondary md:table-cell">{price(f, sv.mrp)}</td>
                        <td data-label={t('products.view.variants.inventory')} className={`px-4 py-2 text-end text-sm font-medium ${svStockColor}`}>
                          {svInventory}
                          <InUnit>{inPacks(svUnits, svInventory)}</InUnit>
                        </td>
                        <td className="hidden px-4 py-2 text-end text-sm text-foreground-muted max-md:!hidden xl:table-cell">{sv.stock_status || '—'}</td>
                        {hasVariantShelf && (
                          <td data-label={t('products.view.variants.shelf')} className="hidden px-4 py-2 xl:table-cell">
                            <ShelfBadges rows={shelfFor(shelfStock, v.id, sv.id)} />
                          </td>
                        )}
                        <td data-label={t('products.columns.status')} className="px-4 py-2 text-center">
                          <StatusToggle
                            active={isOn(sv)}
                            blockedBy={!productActive ? 'product' : !isOn(v) ? 'variant' : null}
                            canWrite={canWrite}
                            busy={status.busy === sv.id}
                            onToggle={() => status.toggle(sv.id, `/api/admin/products/${productId}/variants/${v.id}/sub-variants/${sv.id}`, !isOn(sv))}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
