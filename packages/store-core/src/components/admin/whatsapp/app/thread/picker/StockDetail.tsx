'use client'

import { BellRing } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useMoneyText } from '@/components/admin/support/ops-api'
import { alertKey, variantMatch, type PickerMatch } from './types'
import type { CatalogMatch } from '@/lib/support/inbox-types'

interface Props {
  m: PickerMatch
  canWrite: boolean
  /** alertKey()s this chat is already waiting for. */
  pending: Set<string>
  /** matchKey()s of the picked products. */
  picked: Set<string>
  onToggle: (m: CatalogMatch) => void
  onNotify: (productId: string, variantId: string | null) => void
  busyKey: string | null
}

function Notify({ canWrite, waiting, busy, onClick, label }: { canWrite: boolean; waiting: boolean; busy: boolean; onClick: () => void; label: string }) {
  const t = useTranslations('admin.customers')
  if (waiting) return <span className="text-[11px] text-emerald-700 dark:text-emerald-400 whitespace-nowrap">{t('waThread.stock.willBeTold')}</span>
  if (!canWrite) return null
  return (
    <button type="button" onClick={onClick} disabled={busy} aria-label={label} className="shrink-0 inline-flex items-center gap-1 h-6 max-md:h-control px-2 rounded-md border border-border-default text-[11px] font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50 whitespace-nowrap">
      <BellRing className="w-3 h-3" /> {t('waThread.stock.notify')}
    </button>
  )
}

/** Under a search result: its variants (in stock ones can be picked, out of stock ones can be notified) or the product's own notify button. */
export default function StockDetail({ m, canWrite, pending, picked, onToggle, onNotify, busyKey }: Props) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const variants = m.variants ?? []
  if (!variants.length) {
    if (m.inStock !== false) return null
    const k = alertKey(m.productId)
    return (
      <div className="flex items-center gap-2 ps-[3.25rem] pe-2 pb-1">
        <span className="min-w-0 flex-1 text-[11px] text-foreground-muted">{t('waThread.stock.outNow')}</span>
        <Notify canWrite={canWrite} waiting={pending.has(k)} busy={busyKey === k} onClick={() => onNotify(m.productId, null)} label={t('waThread.stock.notifyName', { name: m.name })} />
      </div>
    )
  }
  return (
    <ul aria-label={t('waThread.stock.variantsOf', { name: m.name })} className="ps-[3.25rem] pe-2 pb-1 space-y-1">
      {variants.map(v => {
        const k = alertKey(m.productId, v.variantId)
        const vm = variantMatch(m, v)
        const on = picked.has(`${vm.productId}:${vm.variantId}`)
        return (
          <li key={v.variantId} className="flex items-center gap-2 min-w-0">
            {v.inStock ? (
              <button type="button" aria-pressed={on} onClick={() => onToggle(vm)} className={`min-w-0 flex-1 text-start rounded-md border px-2 py-1 max-md:min-h-control text-[11px] ${on ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20' : 'border-border-default hover:bg-surface-secondary'}`}>
                <span className="block truncate font-medium text-foreground">{v.name}</span>
                <span className="text-foreground-secondary tabular-nums">{t('waThread.stock.priceInStock', { price: money(vm.price) })}</span>
              </button>
            ) : (
              <>
                <span className="min-w-0 flex-1 rounded-md border border-dashed border-border-default px-2 py-1 text-[11px] text-foreground-muted">
                  <span className="block truncate">{v.name}</span>
                  <span>{t('waThread.stock.outOfStock')}</span>
                </span>
                <Notify canWrite={canWrite} waiting={pending.has(k)} busy={busyKey === k} onClick={() => onNotify(m.productId, v.variantId)} label={t('waThread.stock.notifyVariant', { name: m.name, variant: v.name })} />
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}
