'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import Ltr from '@/components/ui/Ltr'

interface LedgerEntry {
  id: string
  delta: number
  reason: string
  orderNumber: string | null
  couponCode: string | null
  note: string | null
  createdAt: string
}

interface LoyaltyView {
  enabled: boolean
  eligible: boolean
  account: { points: number; lifetimePoints: number; tier: string; tierName: string }
  ledger: LedgerEntry[]
}

const inputClass =
  'w-full px-3 py-1.5 max-md:h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

function entryLabel(entry: LedgerEntry, t: T): string {
  const order = entry.orderNumber
  const code = entry.couponCode
  switch (entry.reason) {
    case 'order_earn':
      return order ? t('customers.loyalty.order', { order }) : t('customers.loyalty.orderPlain')
    case 'order_reversal':
      return order ? t('customers.loyalty.orderReturned', { order }) : t('customers.loyalty.orderReturnedPlain')
    case 'redeem':
      return code != null ? t('customers.loyalty.redeemed', { code }) : t('customers.loyalty.redeemedPlain')
    case 'redeem_refund':
      return code != null ? t('customers.loyalty.refunded', { code }) : t('customers.loyalty.refundedPlain')
    case 'referral':
      return order ? t('customers.loyalty.referral', { order }) : t('customers.loyalty.referralPlain')
    case 'referral_reversal':
      return order ? t('customers.loyalty.referralBack', { order }) : t('customers.loyalty.referralBackPlain')
    default:
      return entry.note || t('customers.loyalty.adjustment')
  }
}

export default function CustomerLoyaltyCard({ customerId }: { customerId: string }) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const canWrite = useCanWrite('customers')
  const { showToast } = useToast()
  const [view, setView] = useState<LoyaltyView | null>(null)
  const [delta, setDelta] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async (quiet = false) => {
    try {
      const res = await fetch(`/api/admin/customers/${customerId}/loyalty`)
      if (res.ok) setView(await res.json())
    } catch {
      if (!quiet) setView(null)
    }
  }, [customerId])

  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => void load(true))

  if (!view || !view.enabled || (!view.eligible && view.ledger.length === 0)) return null

  const points = /^-?\d+$/.test(delta) ? parseInt(delta, 10) : 0
  const valid = points !== 0 && note.trim().length > 0

  const adjust = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!valid || saving) return
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/customers/${customerId}/loyalty`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta: points, note: note.trim() }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        showToast(body?.error || t('customers.loyalty.failed'), 'error')
        return
      }
      setView(body)
      setDelta('')
      setNote('')
      showToast(t('customers.loyalty.adjusted'), 'success')
    } catch {
      showToast(t('customers.loyalty.failed'), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-4">{t('customers.loyalty.title')}</h2>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-2xl font-bold text-foreground">{formatNumber(view.account.points)}</p>
        <span className="min-w-0 text-end text-sm font-medium text-foreground-secondary [overflow-wrap:anywhere]">{view.account.tierName}</span>
      </div>
      <p className="text-xs text-foreground-muted">
        {t('customers.loyalty.everEarned', { n: formatNumber(view.account.lifetimePoints) })}
      </p>

      {view.ledger.length > 0 && (
        <ul className="mt-4 space-y-2">
          {view.ledger.slice(0, 6).map(entry => (
            <li key={entry.id} className="flex items-start justify-between gap-3 text-xs">
              <span className="min-w-0 text-foreground-secondary [overflow-wrap:anywhere]">
                {entryLabel(entry, t)}
                <span className="block text-foreground-muted">
                  {sf.date(entry.createdAt, { day: 'numeric', month: 'short' })}
                </span>
              </span>
              <span className={`shrink-0 tabular-nums ${entry.delta > 0 ? 'font-semibold text-green-600 dark:text-green-400' : 'font-semibold'}`}>
                <Ltr>
                  {entry.delta > 0 ? '+' : ''}
                  {formatNumber(entry.delta)}
                </Ltr>
              </span>
            </li>
          ))}
        </ul>
      )}

      {canWrite && view.eligible && (
        <form onSubmit={adjust} className="mt-4 pt-4 border-t border-border-default space-y-2">
          <label htmlFor="loyalty-delta" className="block text-xs font-medium text-foreground-secondary">
            {t('customers.loyalty.adjust')}
          </label>
          <input
            id="loyalty-delta"
            inputMode="numeric"
            value={delta}
            onChange={e => setDelta(e.target.value.replace(/[^\d-]/g, '').slice(0, 8))}
            placeholder={t('customers.loyalty.deltaPlaceholder')}
            className={inputClass}
          />
          <input
            value={note}
            onChange={e => setNote(e.target.value.slice(0, 500))}
            placeholder={t('customers.loyalty.reasonPlaceholder')}
            aria-label={t('customers.loyalty.reasonLabel')}
            className={inputClass}
          />
          <button
            type="submit"
            disabled={!valid || saving}
            className="w-full px-3 h-control-sm text-sm font-semibold rounded-lg bg-accent-500 hover:bg-accent-600 text-white disabled:opacity-50"
          >
            {saving ? t('customers.loyalty.applying') : t('customers.loyalty.apply')}
          </button>
        </form>
      )}
    </div>
  )
}
