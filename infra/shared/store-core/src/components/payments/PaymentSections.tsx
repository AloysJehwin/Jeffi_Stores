'use client'

import { useId, type ReactNode } from 'react'
import { Banknote, CreditCard, Landmark, PhoneCall, Wallet } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatMoney } from '@jeffi/i18n'
import { manualChoice, type ManualChoice, type PublicManualMethod } from '@/lib/payments/manual-methods/catalog'
import { ManualMethodDetails } from './ManualPayClient'

// Payment picker shared by checkout, pay-now, wallet top-ups and subscriptions: a "UPI" section and an
// "Other payment methods" section (Razorpay's cards / net banking / wallets / EMI, plus bank transfer, COD and
// the B2B manual option when the host has them). Radio semantics; the host keeps its own pay button.

/** 'manual' is the B2B contact-for-payment option; `method:<id>` one of the store's manual methods (PayPal, Wise…). */
export type PaymentChoice = 'upi' | 'razorpay' | 'bank_transfer' | 'cod' | 'manual' | ManualChoice

export interface PaymentRow {
  title?: string
  description?: ReactNode
  /** Shown under the row while it is selected. */
  note?: ReactNode
  disabled?: boolean
}

export interface PaymentSectionsProps {
  amountInr?: number | null
  /** UPI section (PhonePe hosted page or our UPI checkout page). `true` uses the default copy. */
  upi?: boolean | PaymentRow
  /** Cards, net banking, wallets and EMI through Razorpay Checkout. */
  razorpay?: boolean | PaymentRow
  /** A transfer to the store's own account, checked by the store. */
  bankTransfer?: boolean | PaymentRow
  cod?: boolean | PaymentRow
  manual?: boolean | PaymentRow
  /** The store's manual methods; the chosen one shows its payee details. */
  manualMethods?: PublicManualMethod[]
  value: PaymentChoice | null
  onChange: (v: PaymentChoice) => void
  /** Tighter rows for sidebars and banners. */
  compact?: boolean
  /** Radio group name when several pickers share a page. */
  name?: string
  /** `autopay`: subscription copy (UPI Autopay mandate, recurring card). */
  mode?: 'oneoff' | 'autopay'
  /** Drops the UPI section whatever `upi` says (e.g. subscriptions on a store without UPI Autopay). */
  hideUpi?: boolean
}

/** The UPI glyph: the two chevrons, with "UPI" beside them. */
export function UpiMark({ className = 'h-7 w-auto' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 28" className={className} aria-hidden focusable="false">
      <path d="M11 3h6l6 11-6 11h-6l6-11z" fill="#ef7f1a" />
      <path d="M3 3h6l6 11-6 11H3l6-11z" fill="#1a8c3a" />
      <text x="29" y="20" fontSize="15" fontWeight="800" fontFamily="system-ui, sans-serif" fill="currentColor" letterSpacing="0.5" /* i18n-ignore */>
        UPI
      </text>
    </svg>
  )
}

function rowOf(v: boolean | PaymentRow | undefined): PaymentRow | null {
  if (!v) return null
  return v === true ? {} : v
}

export default function PaymentSections({ amountInr, upi, razorpay, bankTransfer, cod, manual, manualMethods, value, onChange, compact, name, mode = 'oneoff', hideUpi }: PaymentSectionsProps) {
  const t = useTranslations('checkout')
  const autoName = useId()
  const group = name ?? `pay-${autoName}`
  const upiRow = hideUpi ? null : rowOf(upi)
  const rzpRow = rowOf(razorpay)
  const bankRow = rowOf(bankTransfer)
  const codRow = rowOf(cod)
  const manualRow = rowOf(manual)
  const autopay = mode === 'autopay'

  const others: { key: PaymentChoice; row: PaymentRow; title: string; description: ReactNode; icon: ReactNode }[] = []
  if (rzpRow)
    others.push({
      key: 'razorpay',
      row: rzpRow,
      title: rzpRow.title ?? (autopay ? t('pay.card') : t('pay.cardsAndMore')),
      description: rzpRow.description ?? (autopay ? t('pay.cardRecurringHint') : t('pay.cardHint')),
      icon: <CreditCard className="h-6 w-6 shrink-0 text-accent-500" aria-hidden />,
    })
  if (bankRow)
    others.push({
      key: 'bank_transfer',
      row: bankRow,
      title: bankRow.title ?? t('pay.bankTransfer'),
      description: bankRow.description ?? t('pay.bankTransferHint'),
      icon: <Landmark className="h-6 w-6 shrink-0 text-foreground-muted" aria-hidden />,
    })
  for (const m of manualMethods ?? [])
    others.push({
      key: manualChoice(m.id),
      row: { note: <ManualMethodDetails method={m} /> },
      title: m.name,
      description: t('manualPay.rowHint'),
      icon: <Wallet className="h-6 w-6 shrink-0 text-foreground-muted" aria-hidden />,
    })
  if (codRow)
    others.push({
      key: 'cod',
      row: codRow,
      title: codRow.title ?? t('pay.cod'),
      description: codRow.description ?? t('pay.codHint'),
      icon: <Banknote className="h-6 w-6 shrink-0 text-green-600 dark:text-green-400" aria-hidden />,
    })
  if (manualRow)
    others.push({
      key: 'manual',
      row: manualRow,
      title: manualRow.title ?? t('pay.contact'),
      description: manualRow.description ?? t('pay.contactHint'),
      icon: <PhoneCall className="h-6 w-6 shrink-0 text-foreground-muted" aria-hidden />,
    })

  const pad = compact ? 'gap-3 p-3' : 'gap-4 p-4'
  const titleCls = compact ? 'text-sm' : 'text-sm sm:text-base'
  const descCls = compact ? 'text-xs' : 'text-xs sm:text-sm'

  const renderRow = (key: PaymentChoice, row: PaymentRow, title: string, description: ReactNode, icon: ReactNode) => {
    const on = value === key
    return (
      <div key={key}>
        <label
          className={`flex cursor-pointer items-center rounded-lg border-2 transition-colors ${pad} ${
            on ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/30' : 'border-border-default hover:border-border-secondary'
          } ${row.disabled ? 'cursor-not-allowed opacity-60' : ''}`}
        >
          <input
            type="radio"
            name={group}
            value={key}
            checked={on}
            disabled={row.disabled}
            onChange={() => onChange(key)}
            className="h-4 w-4 shrink-0 text-accent-600 focus:ring-accent-500"
          />
          <span className="min-w-0 flex-1">
            <span className={`block font-semibold text-foreground ${titleCls}`}>{title}</span>
            {description && <span className={`block text-foreground-secondary ${descCls}`}>{description}</span>}
          </span>
          {icon}
        </label>
        {on && row.note && <div className="mt-2 text-xs text-foreground-secondary">{row.note}</div>}
      </div>
    )
  }

  if (!upiRow && others.length === 0) return null

  return (
    <div className="space-y-4">
      {upiRow && (
        <fieldset className="min-w-0">
          {/* i18n-ignore */}
          <legend className="ui-heading mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">UPI</legend>
          {renderRow(
            'upi',
            upiRow,
            upiRow.title ?? (autopay ? 'UPI Autopay' : 'UPI'),
            upiRow.description ??
              (autopay
                ? amountInr
                  ? t('pay.autopayHintAmount', { amount: formatMoney(amountInr) })
                  : t('pay.autopayHint')
                : t('pay.upiHint')),
            <UpiMark className="h-7 w-auto shrink-0 text-foreground" />
          )}
        </fieldset>
      )}
      {others.length > 0 && (
        <fieldset className="min-w-0">
          <legend className="ui-heading mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{upiRow ? t('pay.otherMethods') : t('pay.methods')}</legend>
          <div className="space-y-2">{others.map(o => renderRow(o.key, o.row, o.title, o.description, o.icon))}</div>
        </fieldset>
      )}
    </div>
  )
}
