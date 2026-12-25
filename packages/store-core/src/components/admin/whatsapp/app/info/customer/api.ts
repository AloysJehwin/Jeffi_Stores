import { formatDate } from '@jeffi/i18n'
import { makeOpsApi } from '@/components/admin/support/ops-api'

/** The customer pages' own endpoints: `cust(`${id}/notes`)`. */
export const cust = makeOpsApi({ base: '/api/admin/customers', chats: 'c' }).api

// On `timeZone`, the store's clock; India's when not given.
export const storeDate = (iso: string | null | undefined, locale = 'en', timeZone?: string) =>
  iso ? formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' }, timeZone) : ''
export const storeTime = (iso: string, locale = 'en', timeZone?: string) =>
  formatDate(iso, locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }, timeZone)

export const field = 'h-7 max-md:h-control min-w-0 flex-1 rounded-lg border border-border-default bg-surface-primary px-2 text-xs text-foreground-primary placeholder:text-foreground-muted'
