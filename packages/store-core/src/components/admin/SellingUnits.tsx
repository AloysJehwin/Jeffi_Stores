'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { badgeCls } from '@/components/admin/kit/tones'
import { useUnitWords } from '@/hooks/useUnitWords'
import { byThePiece, pricesDiffer, type OptionUnits, type ProductUnitRow } from '@/lib/catalog/option-units'

interface Props {
  /** The whole set, default unit first. */
  units: ProductUnitRow[]
  /** What one piece, metre, m², litre or kg costs. */
  price?: number | string | null
  /** The price is the lowest of several. */
  from?: boolean
  /** The stock of the one line these units belong to. */
  stock?: number | string | null
  /** For a variant's line in a table, where price and stock have their own cells. */
  compact?: boolean
  note?: string | null
}

/** The units something sells in, in words: the default one first and strong, the others smaller. */
export default function SellingUnits({ units, price, from = false, stock, compact = false, note }: Props) {
  const t = useTranslations('admin.commerce')
  const words = useUnitWords()
  if (!units.length) return <p className="text-xs text-foreground-muted">{t('units.noneConfigured')}</p>

  const perOne = Number(price) > 0 ? Number(price) : null
  const cost = (text: string) => (from ? t('products.abroad.fromPrice', { price: text }) : text)
  const lines = units.map((u, i) => ({
    key: u.id ?? u.unit,
    first: i === 0,
    name: words.name(u),
    price: perOne == null ? null : words.price(u, perOne),
    limits: words.limits(u),
    stock: words.stock(u, Number(stock)),
    rules: words.rules(u),
    purchase: units.length > 1 && !!u.is_purchase_default,
  }))
  const unused = lines.some(l => l.rules.length) ? t('unitWords.rulesUnused') : null

  if (compact)
    return (
      <div className="space-y-0.5 text-xs text-foreground-muted [overflow-wrap:anywhere]">
        {lines.map(l => {
          // The price column has the price of one piece already.
          const rest = [l.price && (l.price.one || !l.first) ? cost(l.price.unit) : null, ...l.limits, l.purchase ? t('unitWords.purchaseDefault') : null, ...l.rules]
          const detail = rest.filter(Boolean).join(' · ')
          return l.first ? (
            <div key={l.key}>
              <p className="text-sm text-foreground">{l.name}</p>
              {detail && <p>{detail}</p>}
            </div>
          ) : (
            <p key={l.key}>{[l.name, detail].filter(Boolean).join(' · ')}</p>
          )
        })}
        {unused && <p>{unused}</p>}
        {note && <p>{note}</p>}
      </div>
    )

  return (
    <div className="space-y-2">
      <ul className="divide-y divide-border-default">
        {lines.map(l => (
          <li key={l.key} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-2.5 first:pt-0 last:pb-0">
            <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
              <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-foreground ${l.first ? 'text-base font-semibold' : 'text-sm'}`}>
                {l.name}
                {l.first && lines.length > 1 && <span className={badgeCls()}>{t('unitWords.shopDefault')}</span>}
                {l.purchase && <span className={badgeCls()}>{t('unitWords.purchaseDefault')}</span>}
              </p>
              {l.limits.length > 0 && <p className="text-xs text-foreground-muted">{l.limits.join(' · ')}</p>}
              {l.stock && <p className="text-xs text-foreground-muted">{t('unitWords.inStock', { amount: l.stock })}</p>}
              {l.rules.map(r => <p key={r} className="text-xs text-foreground-muted">{r}</p>)}
            </div>
            {l.price && (
              <p className={`tabular-nums ${l.first ? 'text-sm font-semibold text-foreground' : 'text-sm text-foreground-secondary'}`}>
                {cost(l.price.unit)}
                {l.first && l.price.one && <span className="text-xs font-normal text-foreground-muted"> · {l.price.one}</span>}
              </p>
            )}
          </li>
        ))}
      </ul>
      {(unused || note) && <p className="text-xs text-foreground-muted">{[unused, note].filter(Boolean).join(' · ')}</p>}
    </div>
  )
}

interface ProductProps {
  /** A product answer: its price, stock and has_variants. */
  product: any
  units: OptionUnits
  /** What can be sold of it, for whether its price is the lowest of several. */
  lines?: { price?: unknown }[]
}

/** The one set a whole product sells in, with the product's price and, without variants, its stock. */
export function ProductSellingUnits({ product: p, units, lines = [] }: ProductProps) {
  return (
    <SellingUnits
      units={units.units}
      price={p.has_variants ? p.variant_min_price : p.base_price}
      from={pricesDiffer(lines)}
      stock={p.has_variants ? null : p.inventory_quantity}
    />
  )
}

/** The same under the price in a preview: nothing for a product sold by the piece, `different` when its variants differ. */
export function PreviewSellingUnits({ different, ...rest }: Omit<ProductProps, 'units'> & { units: OptionUnits | null; different: string }) {
  const t = useTranslations('admin.commerce')
  const { units } = rest
  if (!units || (units.shared && byThePiece(units.units))) return null
  return (
    <div>
      <p className="mb-1 text-xs uppercase tracking-wide text-foreground-muted">{t('products.view.sections.sellingUnits')}</p>
      {units.shared ? <ProductSellingUnits {...rest} units={units} /> : <p className="text-sm text-foreground-secondary">{different}</p>}
    </div>
  )
}

/** Under a number that prices or counts single pieces: what it comes to in the unit the line sells in. */
export const InUnit = ({ children }: { children?: ReactNode }) => (children ? <span className="block whitespace-normal text-xs font-normal text-foreground-muted">{children}</span> : null)
