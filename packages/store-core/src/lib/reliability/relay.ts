import { AsyncLocalStorage } from 'async_hooks'
import { query, resolveRequestTenant } from '@/lib/shared/db'
import { getCurrentTenant, runWithTenantContext, type TenantContext } from '@/lib/tenancy/tenant-context'
import { errorText, type Query } from './db'
import { drainOutbox, outboxEnabled, pruneOutbox } from './outbox'
import { orderEffectHandlers } from './order-effects'

// Drains event_outbox from inside the app processes. It visits the pod's own database (the flagship, or the pinned
// store's) and every store this process has seen a payment or order for. Safe with any number of replicas (SKIP LOCKED).

const TICK_MS = 15_000
const BATCH = 20
const PRUNE_EVERY = 240 // ticks, about an hour

// Taken at module load, outside any request: a timer started inside one would keep that request's store and headers.
const detached = AsyncLocalStorage.snapshot()

/** Wraps a unit of work so the shutdown drain can wait for it (trackWork). */
type Track = (fn: () => Promise<void>) => () => Promise<void>

interface RelayState {
  timer: ReturnType<typeof setInterval> | null
  stores: Map<string, TenantContext>
  busy: Map<string, Promise<void>>
  stopped: boolean
  track: Track
  ticks: number
}
const holder = globalThis as unknown as { __outboxRelay?: RelayState }
const state = (holder.__outboxRelay ??= { timer: null, stores: new Map(), busy: new Map(), stopped: false, track: fn => fn, ticks: 0 })

const q: Query = (sql, params) => query(sql, params as any[])
const inStore = <T>(ctx: TenantContext | null, fn: () => Promise<T>) => (ctx ? runWithTenantContext(ctx, fn) : fn())

function drain(ctx: TenantContext | null, prune = false): Promise<void> {
  const key = ctx?.tenantId ?? 'default'
  if (state.stopped || state.busy.has(key)) return Promise.resolve()
  const work = state.track(() => inStore(ctx, async () => {
    // A full batch means there is probably more.
    let claimed = BATCH
    while (claimed === BATCH && !state.stopped) claimed = (await drainOutbox(q, orderEffectHandlers, BATCH)).claimed
    if (prune) await pruneOutbox(q)
  }))
  const run = work()
    .catch(e => console.error('[outbox] drain failed', key, errorText(e)))
    .finally(() => { state.busy.delete(key) })
  state.busy.set(key, run)
  return run
}

async function scopes(): Promise<Array<TenantContext | null>> {
  const pinned = process.env.SERVICE_TENANT_SLUG
  if (!pinned && !state.stores.size) return [null]
  const registry = await import('@/lib/tenant-registry')
  if (pinned) {
    const own = await registry.lookupTenantContextBySlug(pinned)
    return own ? [own] : []
  }
  // Looked up again each time (cached there): a store's database can move.
  const stores = await Promise.all([...state.stores.values()].map(s => registry.lookupTenantContextById(s.tenantId).catch(() => null)))
  return [null, ...stores.filter((s): s is TenantContext => !!s)]
}

export async function relayTick(): Promise<void> {
  const prune = ++state.ticks % PRUNE_EVERY === 0
  for (const ctx of await scopes()) await drain(ctx, prune)
}

/** For shutdown: nothing more is claimed; resolves when the running drains finish. */
export function stopOutboxRelay(): Promise<void> {
  state.stopped = true
  if (state.timer) clearInterval(state.timer)
  state.timer = null
  return Promise.all(Array.from(state.busy.values())).then(() => {})
}

/**
 * Starts the interval once per process, remembering the current store; a no-op when the outbox is off or stopping.
 * Returns the stop function.
 */
export function startOutboxRelay(track?: Track): () => Promise<void> {
  if (!outboxEnabled() || process.env.VITEST || state.stopped) return stopOutboxRelay
  if (track) state.track = track
  const ctx = getCurrentTenant()
  if (ctx) state.stores.set(ctx.tenantId, ctx)
  if (!state.timer) {
    detached(() => {
      state.timer = setInterval(() => void relayTick().catch(e => console.error('[outbox] relay', errorText(e))), TICK_MS)
      state.timer.unref?.()
    })
  }
  return stopOutboxRelay
}

/** After a commit that wrote events: remember the store and drain it now, without holding up the caller. */
export async function dispatchOutboxSoon(): Promise<void> {
  const ctx = await resolveRequestTenant().catch(() => null)
  if (ctx) state.stores.set(ctx.tenantId, ctx)
  startOutboxRelay()
  detached(() => setImmediate(() => void drain(ctx)))
}
