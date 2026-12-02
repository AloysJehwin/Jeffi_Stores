import { makeOpsApi } from '@/components/admin/support/ops-api'

/** The customer pages' own endpoints: `cust(`${id}/notes`)`. */
export const cust = makeOpsApi({ base: '/api/admin/customers', chats: 'c' }).api

export const istDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '')
export const istTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })

export const field = 'h-7 min-w-0 flex-1 rounded-lg border border-border-default bg-surface-primary px-2 text-xs text-foreground-primary placeholder:text-foreground-muted'
