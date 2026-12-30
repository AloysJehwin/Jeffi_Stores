'use client'

import { useState, type ReactNode } from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
import type { useTranslations } from 'next-intl'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

/** A collapsible block of the operations panel. */
export function Section({ title, count, children, defaultOpen = true, action }: { title: string; count?: number; children: ReactNode; defaultOpen?: boolean; action?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="border-b border-border-default">
      <div className="flex items-center gap-2 px-3 py-2">
        <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className="flex-1 min-w-0 flex items-center gap-1.5 text-start">
          <ChevronDown className={`w-3.5 h-3.5 shrink-0 text-foreground-muted transition-transform ${open ? '' : '-rotate-90'}`} />
          <span className="min-w-0 text-xs font-semibold uppercase tracking-wide text-foreground-secondary [overflow-wrap:anywhere]">{title}</span>
          {count !== undefined && count > 0 && <span className="text-[10px] rounded-full bg-surface-secondary text-foreground-muted px-1.5">{count}</span>}
        </button>
        {action}
      </div>
      {open && <div className="px-3 pb-3 space-y-2">{children}</div>}
    </section>
  )
}

export function Btn({ children, onClick, disabled, busy, primary, title, href }: { children: ReactNode; onClick?: () => void; disabled?: boolean; busy?: boolean; primary?: boolean; title?: string; href?: string }) {
  const cls = `inline-flex items-center gap-1 h-7 max-md:h-control px-2.5 whitespace-nowrap rounded-lg text-[11px] font-medium disabled:opacity-50 disabled:cursor-not-allowed ${
    primary ? 'bg-primary-500 hover:bg-primary-600 text-white' : 'border border-border-default text-foreground-secondary hover:bg-surface-secondary'
  }`
  if (href && !disabled) {
    return (
      <a href={href} title={title} className={cls}>
        {children}
      </a>
    )
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy} title={title} className={cls}>
      {busy && <Loader2 className="w-3 h-3 animate-spin" />}
      {children}
    </button>
  )
}

const TONES = {
  green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400',
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-400',
  red: 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400',
  violet: 'bg-violet-50 text-violet-700 dark:bg-violet-900/20 dark:text-violet-400',
  muted: 'bg-surface-secondary text-foreground-muted',
}

export function Pill({ tone = 'muted', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold ${TONES[tone]}`}>{children}</span>
}

export const stockTone = (status: string): keyof typeof TONES => (/out/i.test(status) ? 'red' : /low/i.test(status) ? 'amber' : 'green')
/** English without a translator. */
export const stockText = (status: string, qty: number | null, t?: T) => {
  if (/out/i.test(status)) return t ? t('support.stock.out') : 'Out of stock'
  const low = /low/i.test(status)
  if (qty == null) return low ? (t ? t('support.stock.low') : 'Low stock') : t ? t('support.stock.in') : 'In stock'
  if (low) return t ? t('support.stock.lowQty', { qty: String(qty) }) : `Low stock · ${qty}`
  return t ? t('support.stock.inQty', { qty: String(qty) }) : `In stock · ${qty}`
}

/** A server status or payment word in the viewer's language; unknown ones show as sent. */
// i18n-keys: admin.customers.support.value.*
export const statusWord = (s: string | null | undefined, t: T) => (s && t.has(`support.value.${s}`) ? t(`support.value.${s}`) : (s ?? '').replace(/_/g, ' '))
