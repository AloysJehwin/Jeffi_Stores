'use client'

import { useRef } from 'react'
import { useLocale } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { money, type Tone } from '@/components/admin/kit'
import { ap } from '@/lib/shared/admin-path'
import type { BankAccountRow, BankMatchStatus, BankTxnRow } from '@/lib/finance/bank-reconciliation/types'

/** Paise → rupees, paise shown. */
export const rupees = (paise: number | null | undefined) => (paise == null ? '-' : money(paise / 100, 2))

export const STATUS_TONE: Record<BankMatchStatus, Tone> = { unmatched: 'red', suggested: 'amber', partial: 'blue', matched: 'green', ignored: 'muted' }

export function useDay() {
  const f = createFormatters(useLocale())
  return (v: string | null | undefined) => (v ? f.date(v, { day: 'numeric', month: 'short', year: 'numeric' }) || v : '-')
}

/** The last non-null value, so the list and KPIs stay on screen while the next page or account loads. */
export function useLast<T>(v: T | null): T | null {
  const last = useRef(v)
  if (v !== null) last.current = v
  return last.current
}

export function useMonth() {
  const f = createFormatters(useLocale())
  return (v: string) => f.date(`${v.slice(0, 7)}-01`, { month: 'short', year: 'numeric' }) || v
}

export const accountName = (a: Pick<BankAccountRow, 'nickname' | 'bankName' | 'last4'>) => `${a.nickname || a.bankName}${a.last4 ? ` ••${a.last4}` : ''}`

export const linkHref = (href: string | null | undefined) => (href ? ap(href) : null)

export const isCredit = (l: Pick<BankTxnRow, 'creditPaise'>) => l.creditPaise > 0
export const amountOf = (l: Pick<BankTxnRow, 'creditPaise' | 'debitPaise'>) => (l.creditPaise > 0 ? l.creditPaise : l.debitPaise)

/** Money in green, money out red. */
export const amountCls = (credit: boolean) => (credit ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400')

const KNOWN_ERRORS = new Set([
  'unsupported_format', 'password_required', 'wrong_password', 'no_transactions', 'unreadable', 'too_large', 'empty', 'bad_type',
  'already_imported', 'account_not_found', 'file_required', 'bank_required', 'last4_invalid', 'ifsc_invalid', 'currency_invalid',
  'amount_invalid', 'date_invalid', 'not_found', 'has_links', 'line_closed', 'record_overlinked', 'record_not_found', 'direction_mismatch',
  'amount_exceeds_line', 'conflict', 'category_invalid', 'supplier_required', 'tax_invalid', 'not_debit', 'nothing_open', 'already_undone',
  'invalid_body',
])

/** An API error code → its message key under financial.bank.errors. */
export const errorKey = (code: unknown) => `errors.${typeof code === 'string' && KNOWN_ERRORS.has(code) ? code : 'generic'}`

const HISTORY_KEY = 'admin.financial.bank.search'

export function readHistory(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 8) : []
  } catch {
    return []
  }
}

export function pushHistory(q: string): string[] {
  const next = [q, ...readHistory().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 8)
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  } catch {}
  return next
}

export function clearHistory() {
  try {
    localStorage.removeItem(HISTORY_KEY)
  } catch {}
}
