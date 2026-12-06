// Words and dates the tenant tabs share. No 'use client': server and client code both read it.
import type { Formatters } from '@jeffi/i18n'

export type Translate = { (key: string, values?: Record<string, string>): string; has(key: string): boolean }

/** The word for a value from data, or undefined for one without a message (the caller shows what it did before). */
export const known = (t: Translate, base: string, value: string | null | undefined): string | undefined =>
  value && t.has(`${base}.${value}`) ? t(`${base}.${value}`) : undefined

/** ../cells dateIN and dateTimeIN in the reader's language. */
export const dateIn = (f: Formatters, v: string | null | undefined) => (v ? f.date(v, { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
export const dateTimeIn = (f: Formatters, v: string | null | undefined) =>
  v ? f.date(v, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'
