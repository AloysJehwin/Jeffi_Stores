'use client'

import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { Badge } from '@/components/admin/kit'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import AskItemUnavailableButton from './AskItemUnavailableButton'

// A confirmed order's physical lines, each with "Unavailable: ask the customer". The last time we asked and the
// customer's reply come from the order's out_of_stock reply contexts, so they survive a reload.

export interface UnavailableItem {
  id: string
  productId: string | null
  name: string
  quantity: number
  unit: string | null
  /** Units on hand for this line's product, variant or sub-variant; null when unknown. */
  stock: number | null
  askedAt: string | null
  answeredAt: string | null
}

export default function ItemUnavailableCard({ orderId, items }: { orderId: string; items: UnavailableItem[] }) {
  const t = useTranslations('admin.commerce')
  const f = createFormatters(useLocale())
  const when = (v: string) => f.date(v, { dateStyle: 'medium', timeStyle: 'short' })
  if (!items.length) return null
  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-3">
      <div>
        <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('orders.unavailable.cardTitle')}</h3>
        <p className="text-xs text-foreground-muted">{t('orders.unavailable.cardHint')}</p>
      </div>
      {items.map(it => (
        <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-default p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground truncate" title={it.name}>
              {it.productId ? (
                <ProductLink productId={it.productId} name={it.name} className="hover:underline">
                  {it.name}
                </ProductLink>
              ) : (
                it.name
              )}
            </p>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground-muted">
              <span>
                {it.quantity}
                {it.unit ? ` ${it.unit}` : ''}
              </span>
              {it.stock !== null && it.stock < it.quantity && <Badge tone={it.stock <= 0 ? 'red' : 'amber'}>{it.stock <= 0 ? t('orders.unavailable.outOfStock') : t('orders.unavailable.inStock', { count: it.stock })}</Badge>}
              {it.answeredAt ? (
                <span className="text-green-600 dark:text-green-400">{t('orders.unavailable.replied', { when: when(it.answeredAt) })}</span>
              ) : it.askedAt ? (
                <span>{t('orders.unavailable.askedWaiting', { when: when(it.askedAt) })}</span>
              ) : null}
            </p>
          </div>
          <AskItemUnavailableButton orderId={orderId} itemId={it.id} itemName={it.name} askedAt={it.askedAt} />
        </div>
      ))}
    </div>
  )
}
