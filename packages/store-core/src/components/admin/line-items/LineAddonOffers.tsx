'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { signed } from '@/components/admin/kit/format'
import { newCustomLineItem, startGstRate, type LineItem } from '@/components/admin/LineItemsSection'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { productLabel } from '@/lib/catalog/product-label'
import { addonQuantity, coverText, offersFor, type AddonOffer, type ProductAddon } from '@/lib/catalog/product-addons-shared'

// One fetch per product for the page's life; failures are not cached.
const cache = new Map<string, Promise<ProductAddon[]>>()

export function clearLineAddonCache() {
  cache.clear()
}

function loadAddons(productId: string): Promise<ProductAddon[]> {
  let p = cache.get(productId)
  if (!p) {
    p = fetch(`/api/admin/products/${productId}/addons`, { credentials: 'same-origin' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => (Array.isArray(d?.addons) ? (d.addons as ProductAddon[]) : []))
    p.catch(() => cache.delete(productId))
    cache.set(productId, p)
  }
  return p
}

interface Props {
  line: LineItem
  items: LineItem[]
  /** Inserts the new add-on line directly after `line`. */
  onInsert: (added: LineItem) => void
}

export default function LineAddonOffers({ line, items, onInsert }: Props) {
  const t = useTranslations('admin.commerce')
  const tp = useTranslations('admin.commerce.productAddons')
  const currency = useStoreConfig().region?.currency
  const india = useStoreIsIndia()
  const [addons, setAddons] = useState<ProductAddon[]>([])
  const productId = line.product_id

  useEffect(() => {
    if (!productId) return
    let live = true
    loadAddons(productId).then(
      a => live && setAddons(a),
      () => live && setAddons([])
    )
    return () => {
      live = false
    }
  }, [productId])

  if (!productId) return null
  const offers = offersFor(addons, line.variant_id, line.sub_variant_id || null)
  if (offers.length === 0) return null

  // Scanned lines already carry the variant in product_name ("Belt — AA108"); don't repeat it.
  const name = line.product_name.trim()
  const label = productLabel({
    product_name: name,
    variant_name: line.variant_name && !name.includes(line.variant_name.trim()) ? line.variant_name : null,
    sub_variant_name: line.sub_variant_name && !name.includes(line.sub_variant_name.trim()) ? line.sub_variant_name : null,
  })
  const cover = (o: AddonOffer) => coverText(tp, o.duration_months)
  const isAdded = (o: AddonOffer) => items.some(i => i.addon_of === line.id && i.addon_id === o.id)

  function add(o: AddonOffer) {
    const c = cover(o)
    const perUnit = o.per_unit && (!line.buy_mode || line.buy_mode === 'unit')
    onInsert({
      ...newCustomLineItem(india),
      product_name: `${o.name}${c ? ` (${c})` : ''} - ${label}`,
      hsn_code: o.hsn_code ?? '',
      gst_rate: india ? String(o.gst_rate) : startGstRate(false),
      quantity: o.per_unit ? addonQuantity(true, Number(line.quantity), line.buy_mode) : 1,
      unit: 'NOS',
      unit_price: o.price,
      mrp: 0,
      discount_pct: 0,
      is_custom: true,
      addon_of: line.id,
      addon_id: o.id,
      addon_per_unit: perUnit,
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('lineAddons.title')}>
      <span className="text-xs font-medium text-foreground-muted">{t('lineAddons.title')}</span>
      {offers.map(o => {
        const added = isAdded(o)
        const c = cover(o)
        const price = signed(o.price, currency)
        return (
          <button
            key={o.id}
            type="button"
            disabled={added}
            aria-pressed={added}
            aria-label={added ? t('lineAddons.addedLabel', { name: o.name }) : t('lineAddons.add', { name: o.name })}
            onClick={() => add(o)}
            className="inline-flex items-center gap-1.5 h-control-sm px-2.5 rounded-lg border border-border-default text-xs font-medium text-foreground-secondary hover:bg-surface-secondary hover:text-foreground transition-colors disabled:opacity-60 disabled:cursor-default disabled:hover:bg-transparent"
          >
            <span aria-hidden>{added ? '✓' : '+'}</span>
            <span>{o.name}</span>
            {c && <span className="text-foreground-muted">{c}</span>}
            <span className="tabular-nums">{added ? t('lineAddons.added') : price}</span>
          </button>
        )
      })}
    </div>
  )
}
