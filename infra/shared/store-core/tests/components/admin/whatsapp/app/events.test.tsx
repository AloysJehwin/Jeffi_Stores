import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import { WaEventsProvider, useWaEvents } from '@/components/admin/whatsapp/app/events'
import type { SupportEvent } from '@/lib/support/types'

class FakeES {
  static instances: FakeES[] = []
  static CLOSED = 2
  readyState = 1
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  constructor(public url: string) {
    FakeES.instances.push(this)
  }
  close() {
    this.closed = true
    this.readyState = 2
  }
  emit(d: unknown) {
    this.onmessage?.({ data: JSON.stringify(d) })
  }
}

function Listener({ onEvent }: { onEvent: (e: SupportEvent) => void }) {
  useWaEvents(onEvent)
  return null
}

beforeEach(() => {
  FakeES.instances = []
  vi.stubGlobal('EventSource', FakeES)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('WaEventsProvider', () => {
  it('opens one EventSource and fans events out to every handler, skipping hello', () => {
    const a = vi.fn()
    const b = vi.fn()
    const { unmount } = render(
      <WaEventsProvider>
        <Listener onEvent={a} />
        <Listener onEvent={b} />
      </WaEventsProvider>
    )
    expect(FakeES.instances).toHaveLength(1)
    expect(FakeES.instances[0].url).toBe('/api/admin/whatsapp/stream')
    const msg = { kind: 'session', sessionId: 's-1', session: { id: 's-1', unread: 1 } }
    act(() => {
      FakeES.instances[0].emit({ kind: 'hello' })
      FakeES.instances[0].emit(msg)
    })
    expect(a).toHaveBeenCalledTimes(1)
    expect(a).toHaveBeenCalledWith(msg)
    expect(b).toHaveBeenCalledWith(msg)
    unmount()
    expect(FakeES.instances[0].closed).toBe(true)
  })

  it('reconnects with backoff after the stream closes', () => {
    vi.useFakeTimers()
    render(
      <WaEventsProvider>
        <Listener onEvent={vi.fn()} />
      </WaEventsProvider>
    )
    // The browser retries a dropped stream itself; only one it gave up on (CLOSED) needs our backoff.
    act(() => {
      FakeES.instances[0].readyState = FakeES.CLOSED
      FakeES.instances[0].onerror?.call(null)
    })
    expect(FakeES.instances[0].closed).toBe(true)
    act(() => {
      vi.advanceTimersByTime(2100)
    })
    expect(FakeES.instances).toHaveLength(2)
  })
})
