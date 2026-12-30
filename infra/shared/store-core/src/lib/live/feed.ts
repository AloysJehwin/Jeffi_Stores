import { publish, subscribe } from '@/lib/shared/pubsub'
import { quietTable } from './tables'

// The change feed behind live refresh. db.ts reports the tables every committed write touched (write-hook.ts);
// they go out on the store's pub/sub channel, so a write in any service (storefront, webhooks, cron, another
// admin) reaches the pages open on every instance. Table names only: a page decides whether to refresh.

export type LiveFrame = { kind: 'live'; tenantId: string | null; tables: string[]; at: number }

const ALL = 'live:all'
const channel = (tenantId: string | null) => `live:${tenantId ?? 'default'}`
// Writes close together (one request, an import) go out as one frame.
const COALESCE_MS = 300

const pending = new Map<string, { tenantId: string | null; tables: Set<string>; timer: ReturnType<typeof setTimeout> }>()

function queue(tenantId: string | null, tables: string[]) {
  const id = tenantId ?? ''
  const hit = pending.get(id)
  if (hit) {
    tables.forEach(t => hit.tables.add(t))
    return
  }
  const entry = {
    tenantId,
    tables: new Set(tables),
    timer: setTimeout(() => {
      pending.delete(id)
      const frame: LiveFrame = { kind: 'live', tenantId, tables: [...entry.tables].sort(), at: Date.now() }
      void publish(channel(tenantId), frame).catch(() => {})
      void publish(ALL, frame).catch(() => {})
    }, COALESCE_MS),
  }
  pending.set(id, entry)
}

// A read (drawing a page, its RSC refresh, a browser's GET) may write bookkeeping rows. Those never announce, or an
// open page would refresh itself again and again. Actions, other API calls and jobs (GET with a bearer: cron) do.
async function reading(): Promise<boolean> {
  try {
    const { headers } = await import('next/headers')
    const h = await headers()
    if (h.get('next-action')) return false
    const method = h.get('x-request-method') // set by the middleware
    if (method) return (method === 'GET' || method === 'HEAD') && !h.get('authorization')
    return h.get('rsc') === '1' || h.get('sec-fetch-dest') === 'document'
  } catch {
    return false // outside a request: a job
  }
}

/** Announces committed writes. Never throws, never waits on the network. */
export function noteLiveWrites(tenant: { tenantId: string } | null, tables: Iterable<string>): void {
  const loud = [...new Set(tables)].filter(t => !quietTable(t))
  if (!loud.length) return
  void reading().then(read => {
    if (!read) queue(tenant?.tenantId ?? null, loud)
  })
}

/** The store's frames; 'all' gets every store's (the controller). */
export function subscribeLiveChanges(tenantId: string | null | 'all', handler: (frame: LiveFrame) => void): () => void {
  return subscribe<LiveFrame>(tenantId === 'all' ? ALL : channel(tenantId), handler)
}
