import { formatDate } from '@jeffi/i18n'
import { makeOpsApi } from '@/components/admin/support/ops-api'

/** The customer pages' own endpoints: `cust(`${id}/notes`)`. */
export const cust = makeOpsApi({ base: '/api/admin/customers', chats: 'c' }).api

export const istDate = (iso: string | null | undefined, locale = 'en') => (iso ? formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' }) : '')
export const istTime = (iso: string, locale = 'en') => formatDate(iso, locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })

export const field = 'h-7 min-w-0 flex-1 rounded-lg border border-border-default bg-surface-primary px-2 text-xs text-foreground-primary placeholder:text-foreground-muted'
