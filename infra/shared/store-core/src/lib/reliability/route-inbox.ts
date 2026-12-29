import { query } from '@/lib/shared/db'
import type { Query } from './db'
import { withWebhookInbox, type WebhookEvent } from './inbox'

/** The inbox in the database of the current request (the store's inside runWithTenantContext). */
const q: Query = (sql, params) => query(sql, params as any[])

export function inWebhookInbox<T extends { status: number }>(
  event: WebhookEvent,
  handle: (failed: (e: unknown) => void) => Promise<T>,
  answers: { duplicate: () => T; inFlight: () => T }
): Promise<T> {
  return withWebhookInbox(q, event, handle, answers)
}
