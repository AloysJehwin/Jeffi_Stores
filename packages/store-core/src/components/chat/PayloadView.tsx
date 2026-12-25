'use client'

import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Ltr from '@/components/ui/Ltr'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import { ORDER_STATUSES } from '@/lib/orders/status-flow'
import type { ConfirmPayload, SupportPayload } from '@/lib/support/types'

const STATUS_TONE: Record<string, string> = {
  delivered: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  shipped: 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300',
  cancelled: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
}

const SETTLED = ['done', 'confirmed', 'declined', 'failed', 'expired']


function ConfirmCard({ p, onDecide }: { p: ConfirmPayload; onDecide?: (actionId: string, d: 'confirm' | 'decline') => Promise<void> }) {
  const t = useTranslations('ui.chat.confirm')
  const tc = useTranslations('common')
  const [busy, setBusy] = useState<'confirm' | 'decline' | null>(null)
  const decide = async (d: 'confirm' | 'decline') => {
    if (!onDecide || busy) return
    setBusy(d)
    try {
      await onDecide(p.actionId, d)
    } finally {
      setBusy(null)
    }
  }
  // i18n-keys: ui.chat.confirm.status.*
  const settled = p.status && SETTLED.includes(p.status) ? t(`status.${p.status}`) : null
  return (
    <div className="rounded-xl border border-border-default bg-surface p-3 space-y-2 text-foreground">
      <p className="text-sm font-semibold [overflow-wrap:anywhere]">{p.title}</p>
      {p.detail && <p className="text-xs text-foreground-secondary whitespace-pre-wrap [overflow-wrap:anywhere]">{p.detail}</p>}
      {p.status === 'pending' && onDecide ? (
        <div className="flex gap-2 pt-1">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => decide('confirm')}
            className="flex-1 py-1.5 max-md:min-h-control rounded-lg text-xs font-semibold bg-primary-500 hover:bg-primary-600 text-white disabled:opacity-60"
          >
            {busy === 'confirm' ? t('working') : p.confirmLabel || tc('actions.confirm')}
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => decide('decline')}
            className="flex-1 py-1.5 max-md:min-h-control rounded-lg text-xs font-semibold border border-border-default hover:bg-surface-secondary disabled:opacity-60"
          >
            {busy === 'decline' ? '…' : t('decline')}
          </button>
        </div>
      ) : (
        <p className={`text-xs font-medium ${p.status === 'failed' ? 'text-red-500' : p.status === 'done' ? 'text-emerald-600' : 'text-foreground-muted'}`}>
          {p.status === 'pending' ? t('waiting') : settled}
          {p.resultText ? ` · ${p.resultText}` : ''}
        </p>
      )}
    </div>
  )
}

interface Props {
  payloads: SupportPayload[]
  /** Customer only: answer an action the assistant proposed. */
  onDecide?: (actionId: string, d: 'confirm' | 'decline') => Promise<void>
  /** Customer only: a suggestion chip sends its text. */
  onChip?: (text: string) => void
  /** Where an order card leads (customer: their order page; admin: the order in admin). */
  orderHref?: (id: string) => string
}

/** Rich parts of a message: confirm cards, order cards, reply chips, links. */
export default function PayloadView({ payloads, onDecide, onChip, orderHref }: Props) {
  const tStatus = useTranslations('ui.chat.orderStatus')
  const fmt = useStoreFormatters()
  const prices = useShopperPrices()
  if (!payloads.length) return null
  return (
    <div className="space-y-2 mt-1.5">
      {payloads.map((p, i) => {
        if (p.type === 'confirm') return <ConfirmCard key={i} p={p} onDecide={onDecide} />
        if (p.type === 'orders')
          return (
            <div key={i} className="space-y-1.5">
              {p.orders.map(o => {
                const body = (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 text-xs font-bold [overflow-wrap:anywhere]"><Ltr>#{o.number}</Ltr></span>
                      <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize ${STATUS_TONE[o.status] ?? 'bg-surface-secondary text-foreground-secondary'}`}>
                        {/* i18n-keys: ui.chat.orderStatus.* */}
                        {ORDER_STATUSES.includes(o.status) ? tStatus(o.status) : o.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    {o.items && <p className="text-xs text-foreground-secondary truncate mt-0.5">{o.items}</p>}
                    <div className="flex items-center justify-between gap-2 mt-0.5 text-[11px] text-foreground-muted">
                      <span>{fmt.date(o.placedAt, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                      <span className="font-semibold text-foreground">{prices.plain(Number(o.total), 2)}</span>
                    </div>
                  </>
                )
                // phone-controls: keep (an order card, taller than 44)
                const cls = 'block w-full text-start px-3 py-2 rounded-xl border border-border-default bg-surface text-foreground'
                return orderHref ? (
                  <a key={o.id} href={orderHref(o.id)} className={`${cls} hover:border-primary-300 dark:hover:border-primary-700`}>
                    {body}
                  </a>
                ) : (
                  <div key={o.id} className={cls}>
                    {body}
                  </div>
                )
              })}
            </div>
          )
        if (p.type === 'chips')
          return (
            <div key={i} className="flex flex-wrap gap-1.5 max-md:gap-y-2">
              {p.chips.map(c => (
                <button
                  key={c.label}
                  type="button"
                  disabled={!onChip}
                  onClick={() => onChip?.(c.text)}
                  className="px-3 py-1.5 max-md:relative max-md:hit-44 text-xs font-medium rounded-full border border-primary-300 dark:border-primary-700 text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20 enabled:hover:bg-primary-100 dark:enabled:hover:bg-primary-900/40 disabled:opacity-70"
                >
                  {c.label}
                </button>
              ))}
            </div>
          )
        if (p.type === 'links')
          return (
            <div key={i} className="space-y-1">
              {p.links.map(l => (
                <a
                  key={l.href}
                  href={l.href}
                  target={/^https?:/.test(l.href) ? '_blank' : undefined}
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-3 py-2 max-md:min-h-control rounded-lg bg-surface border border-border-default hover:border-primary-300 dark:hover:border-primary-700 text-sm text-foreground"
                >
                  <span className="truncate">{l.label}</span>
                  <ChevronRight className="w-3.5 h-3.5 ms-auto text-foreground-muted shrink-0" />
                </a>
              ))}
            </div>
          )
        return null
      })}
    </div>
  )
}
