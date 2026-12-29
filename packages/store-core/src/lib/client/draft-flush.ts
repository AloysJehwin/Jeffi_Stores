// Before a draft is handed over on request, open editors save what they have not saved yet.
// Editors register a flush; other tabs of this browser are asked over a BroadcastChannel and
// say when they are done. Saving early never hurts, so every pending save is flushed.

type Flush = () => Promise<void> | void

const flushes = new Set<Flush>()
const CHANNEL = 'jeffi-draft-flush'
let channel: BroadcastChannel | null = null

async function runLocal() {
  await Promise.allSettled([...flushes].map(f => Promise.resolve().then(f)))
}

function onMessage(e: MessageEvent) {
  const m = e.data as { type?: string; id?: string } | null
  if (m?.type !== 'flush' || !flushes.size) return
  channel?.postMessage({ type: 'ack', id: m.id })
  void runLocal().finally(() => channel?.postMessage({ type: 'done', id: m.id }))
}

function chan(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null
  if (!channel) {
    channel = new BroadcastChannel(CHANNEL)
    channel.onmessage = onMessage
  }
  return channel
}

/** Saves what this tab's editors have pending (before the page reloads for a release). */
export function flushThisTab(): Promise<void> {
  return runLocal()
}

/** Register a flush for this tab (an editor's pending save); returns the unregister. */
export function registerDraftFlush(fn: Flush): () => void {
  flushes.add(fn)
  chan()
  return () => {
    flushes.delete(fn)
  }
}

/**
 * Flush pending draft saves in this tab and the browser's other tabs. Resolves once every tab
 * that answered within `ackMs` is done, or after `timeoutMs`.
 */
export async function flushOpenDrafts(opts: { ackMs?: number; timeoutMs?: number } = {}): Promise<void> {
  const local = runLocal()
  const c = chan()
  if (!c) return void (await local)
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  let acked = 0
  let done = 0
  let wake: (() => void) | null = null
  const listen = (e: MessageEvent) => {
    const m = e.data as { type?: string; id?: string } | null
    if (m?.id !== id) return
    if (m.type === 'ack') acked++
    if (m.type === 'done') done++
    wake?.()
  }
  c.addEventListener('message', listen)
  try {
    c.postMessage({ type: 'flush', id })
    const deadline = Date.now() + (opts.timeoutMs ?? 4000)
    await new Promise(r => setTimeout(r, opts.ackMs ?? 250))
    while (done < acked && Date.now() < deadline) {
      await new Promise<void>(r => {
        wake = r
        setTimeout(r, Math.max(0, deadline - Date.now()))
      })
    }
    await local
  } finally {
    wake = null
    c.removeEventListener('message', listen)
  }
}
