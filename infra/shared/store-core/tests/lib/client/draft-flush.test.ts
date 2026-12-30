import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// In-memory BroadcastChannel: a message reaches every other instance of the same name.
class FakeBC {
  static all = new Set<FakeBC>()
  onmessage: ((e: { data: unknown }) => void) | null = null
  private listeners = new Set<(e: { data: unknown }) => void>()
  constructor(public name: string) {
    FakeBC.all.add(this)
  }
  postMessage(data: unknown) {
    for (const o of FakeBC.all) {
      if (o === this || o.name !== this.name) continue
      queueMicrotask(() => {
        o.onmessage?.({ data })
        o.listeners.forEach(l => l({ data }))
      })
    }
  }
  addEventListener(_t: string, fn: (e: { data: unknown }) => void) {
    this.listeners.add(fn)
  }
  removeEventListener(_t: string, fn: (e: { data: unknown }) => void) {
    this.listeners.delete(fn)
  }
}

const NAME = 'jeffi-draft-flush'

async function load() {
  vi.resetModules()
  return import('@/lib/client/draft-flush')
}

/** Another tab: answers a flush with an ack, then done after `doneAfterMs` (never when null). */
function otherTab(doneAfterMs: number | null) {
  const tab = new FakeBC(NAME)
  const seen: any[] = []
  tab.onmessage = e => {
    const msg = e.data as { type: string; id: string }
    seen.push(msg)
    if (msg.type !== 'flush') return
    tab.postMessage({ type: 'ack', id: msg.id })
    if (doneAfterMs != null) setTimeout(() => tab.postMessage({ type: 'done', id: msg.id }), doneAfterMs)
  }
  return { tab, seen }
}

beforeEach(() => {
  FakeBC.all.clear()
  vi.stubGlobal('BroadcastChannel', FakeBC)
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('registerDraftFlush', () => {
  it('flushOpenDrafts runs registered flushes, unregister removes one', async () => {
    const { registerDraftFlush, flushOpenDrafts } = await load()
    const a = vi.fn()
    const b = vi.fn().mockResolvedValue(undefined)
    const offA = registerDraftFlush(a)
    registerDraftFlush(b)
    const p = flushOpenDrafts({ ackMs: 5 })
    await vi.advanceTimersByTimeAsync(10)
    await p
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    offA()
    const p2 = flushOpenDrafts({ ackMs: 5 })
    await vi.advanceTimersByTimeAsync(10)
    await p2
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(2)
  })

  it('a throwing flush does not reject or stop the others', async () => {
    const { registerDraftFlush, flushOpenDrafts } = await load()
    const ok = vi.fn()
    registerDraftFlush(() => {
      throw new Error('boom')
    })
    registerDraftFlush(ok)
    const p = flushOpenDrafts({ ackMs: 5 })
    await vi.advanceTimersByTimeAsync(10)
    await expect(p).resolves.toBeUndefined()
    expect(ok).toHaveBeenCalled()
  })
})

describe('flushOpenDrafts without BroadcastChannel', () => {
  it('runs the local flushes and returns', async () => {
    vi.stubGlobal('BroadcastChannel', undefined)
    const { registerDraftFlush, flushOpenDrafts } = await load()
    const fn = vi.fn()
    registerDraftFlush(fn)
    await flushOpenDrafts()
    expect(fn).toHaveBeenCalledTimes(1)
  })
})

describe('flushOpenDrafts with other tabs', () => {
  it('resolves after ackMs when no other tab answers', async () => {
    const { flushOpenDrafts } = await load()
    let resolved = false
    const p = flushOpenDrafts({ ackMs: 50, timeoutMs: 1000 }).then(() => (resolved = true))
    await vi.advanceTimersByTimeAsync(40)
    expect(resolved).toBe(false)
    await vi.advanceTimersByTimeAsync(20)
    await p
    expect(resolved).toBe(true)
  })

  it('waits for a tab that acks and then reports done', async () => {
    const { registerDraftFlush, flushOpenDrafts } = await load()
    const fn = vi.fn()
    registerDraftFlush(fn)
    const { seen } = otherTab(200)
    let resolved = false
    const p = flushOpenDrafts({ ackMs: 10, timeoutMs: 2000 }).then(() => (resolved = true))
    await vi.advanceTimersByTimeAsync(100)
    expect(resolved).toBe(false)
    await vi.advanceTimersByTimeAsync(150)
    await p
    expect(resolved).toBe(true)
    expect(seen[0]).toMatchObject({ type: 'flush' })
    expect(fn).toHaveBeenCalled()
  })

  it('gives up after timeoutMs when a tab acks but never finishes', async () => {
    const { flushOpenDrafts } = await load()
    otherTab(null)
    let resolved = false
    const p = flushOpenDrafts({ ackMs: 10, timeoutMs: 500 }).then(() => (resolved = true))
    await vi.advanceTimersByTimeAsync(400)
    expect(resolved).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    await p
    expect(resolved).toBe(true)
  })

  it('ignores replies for another flush id', async () => {
    const { flushOpenDrafts } = await load()
    const tab = new FakeBC(NAME)
    tab.onmessage = () => {
      tab.postMessage({ type: 'ack', id: 'other' })
    }
    let resolved = false
    const p = flushOpenDrafts({ ackMs: 20, timeoutMs: 1000 }).then(() => (resolved = true))
    await vi.advanceTimersByTimeAsync(30)
    await p
    expect(resolved).toBe(true)
  })
})

describe('answering another tab', () => {
  it('a tab with registered flushes acks, flushes, then says done', async () => {
    const { registerDraftFlush } = await load()
    const fn = vi.fn()
    registerDraftFlush(fn)
    const asker = new FakeBC(NAME)
    const got: any[] = []
    asker.onmessage = e => got.push(e.data)
    asker.postMessage({ type: 'flush', id: 'x1' })
    await vi.advanceTimersByTimeAsync(10)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(got.map(g => g.type)).toEqual(['ack', 'done'])
    expect(got.every(g => g.id === 'x1')).toBe(true)
  })

  it('a tab with nothing registered stays silent', async () => {
    const { registerDraftFlush } = await load()
    registerDraftFlush(() => {})()
    const asker = new FakeBC(NAME)
    const got: any[] = []
    asker.onmessage = e => got.push(e.data)
    asker.postMessage({ type: 'flush', id: 'x2' })
    await vi.advanceTimersByTimeAsync(10)
    expect(got).toEqual([])
  })

  it('ignores non-flush messages', async () => {
    const { registerDraftFlush } = await load()
    const fn = vi.fn()
    registerDraftFlush(fn)
    const asker = new FakeBC(NAME)
    asker.postMessage({ type: 'ack', id: 'x3' })
    asker.postMessage(null)
    await vi.advanceTimersByTimeAsync(10)
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('flushThisTab', () => {
  it("saves this tab's editors without asking the other tabs", async () => {
    const { registerDraftFlush, flushThisTab } = await load()
    const fn = vi.fn()
    registerDraftFlush(fn)
    const { seen } = otherTab(0)
    await flushThisTab()
    await vi.advanceTimersByTimeAsync(10)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(seen).toEqual([])
  })
})
