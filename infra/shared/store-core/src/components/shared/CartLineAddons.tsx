'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { coverText, type PricedOffer, type ResolvedAddon } from '@/lib/catalog/product-addons-shared'

/** A cart line's services and warranty: what its variant offers, ticked when picked, and what they add. */
export default function CartLineAddons({
  item,
  onChange,
}: {
  item: { id: string; addon_ids?: string[]; addons?: ResolvedAddon[]; available_addons?: PricedOffer[] }
  onChange: (addonIds: string[]) => Promise<void> | void
}) {
  const t = useTranslations('checkout.addons')
  const fmt = useStoreFormatters()
  const [busy, setBusy] = useState(false)
  const offers = item.available_addons ?? []
  if (offers.length === 0) return null
  const picked = new Set((item.addons ?? []).map(a => a.addon_id))
  const total = (item.addons ?? []).reduce((s, a) => s + Number(a.total || 0), 0)
  const toggle = async (id: string) => {
    const next = picked.has(id) ? [...picked].filter(x => x !== id) : [...picked, id]
    setBusy(true)
    try {
      await onChange(next)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ui-card mt-3 rounded-lg border border-border-default p-3 space-y-2" data-testid="cart-line-addons">
      <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('title')}</p>
      {offers.map(o => {
        const cover = o.kind === 'warranty' ? coverText(t, o.duration_months) : null
        return (
          <label key={o.id} className="flex items-start gap-2 text-sm cursor-pointer">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-accent-500" disabled={busy} checked={picked.has(o.id)} onChange={() => toggle(o.id)} />
            <span className="flex-1 min-w-0 text-foreground-secondary">
              {o.name}
              {cover && <span className="ms-1 text-xs text-foreground-muted">({cover})</span>}
            </span>
            <span className="text-foreground whitespace-nowrap">+{fmt.money(o.charged_price)}</span>
          </label>
        )
      })}
      {total > 0 && <p className="text-xs text-foreground-secondary">{t('lineTotal', { amount: fmt.money(total) })}</p>}
    </div>
  )
}

/** Read-only list of a line's services and warranty (checkout review, order pages). */
export function AddonLineList({
  addons,
}: {
  addons: Array<{ name: string; kind: string; duration_months?: number | null; quantity: number | string; total: number | string }> | undefined
}) {
  const t = useTranslations('checkout.addons')
  const fmt = useStoreFormatters()
  if (!addons?.length) return null
  return (
    <ul className="mt-2 space-y-0.5" data-testid="line-addons">
      {addons.map((a, i) => {
        const cover = a.kind === 'warranty' ? coverText(t, a.duration_months) : null
        const qty = Number(a.quantity)
        return (
          <li key={`${a.name}-${i}`} className="flex justify-between gap-3 text-xs text-foreground-secondary">
            <span>
              + {a.name}
              {cover ? ` (${cover})` : ''}
              {qty > 1 ? ` × ${qty}` : ''}
            </span>
            <span className="whitespace-nowrap">{fmt.money(Number(a.total))}</span>
          </li>
        )
      })}
    </ul>
  )
}
