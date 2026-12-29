import { describe, it, expect, vi, afterEach } from 'vitest'

const work = vi.hoisted(() => ({ unsaved: false, used: false }))
vi.mock('@/lib/client/live-refresh', () => ({ unsavedWork: () => work.unsaved, pageUsed: () => work.used }))

import { handOff, takeHandoffs, inApp, type ChannelLike } from '@/lib/client/open-handoff'

// One in-memory channel per site, delivering like BroadcastChannel: to every other end, never back to the sender.
function bus() {
  const ends = new Set<ChannelLike>()
  const posted: any[] = []
  const open = (): ChannelLike => {
    const end: ChannelLike = {
      onmessage: null,
      postMessage(m) {
        posted.push(m)
        for (const o of [...ends]) if (o !== end) o.onmessage?.({ data: JSON.parse(JSON.stringify(m)) } as MessageEvent)
      },
      close() {
        ends.delete(end)
      },
    }
    ends.add(end)
    return end
  }
  return { open, posted, ends }
}

// Another admin tab or app window, as it answers.
function other(open: () => ChannelLike, me: { tab: string; app?: boolean; busy?: boolean; seen?: number; visible?: boolean; takes?: boolean }) {
  const went: string[] = []
  const ch = open()
  ch.onmessage = ({ data: m }) => {
    if (m.kind === 'ask') ch.postMessage({ kind: 'here', id: m.id, tab: me.tab, seen: me.seen ?? 1, app: !!me.app, busy: !!me.busy, visible: !!me.visible })
    if (m.kind === 'go' && m.tab === me.tab) {
      went.push(m.to)
      if (me.takes !== false) ch.postMessage({ kind: 'taken', id: m.id, tab: me.tab })
    }
  }
  return went
}

const quick = { ask: 5, take: 30 }

afterEach(() => {
  work.unsaved = false
  work.used = false
  window.history.replaceState({}, '', '/')
  vi.restoreAllMocks()
})

describe('handOff', () => {
  it('opens here when no admin is open, or the browser has no channel', async () => {
    const { open } = bus()
    expect(await handOff('/orders/o1', { ...quick, open })).toBeNull()
    expect(await handOff('/orders/o1', { ...quick, open: () => null })).toBeNull()
  })

  it('gives the page to the tab last in front, never to one with unsaved work', async () => {
    const { open } = bus()
    const old = other(open, { tab: 'old', seen: 10 })
    const recent = other(open, { tab: 'recent', seen: 30, visible: true })
    const busy = other(open, { tab: 'busy', seen: 50, busy: true })
    expect(await handOff('/orders/o1', { ...quick, open })).toEqual({ by: 'tab', visible: true })
    expect(recent).toEqual(['/orders/o1'])
    expect(old).toEqual([])
    expect(busy).toEqual([])
  })

  it('prefers the installed app, and on a phone gives it to nothing else', async () => {
    const { open } = bus()
    const tab = other(open, { tab: 'tab', seen: 99 })
    const app = other(open, { tab: 'app', app: true, seen: 1 })
    expect(await handOff('/orders/o1', { ...quick, open })).toEqual({ by: 'app', visible: false })
    expect(app).toEqual(['/orders/o1'])
    expect(tab).toEqual([])

    const phone = bus()
    other(phone.open, { tab: 'tab', seen: 99 })
    expect(await handOff('/orders/o1', { ...quick, open: phone.open, tabs: false })).toBeNull()
  })

  it('opens here when the chosen one never says it took the page, and lets go of the channel', async () => {
    const { open, ends } = bus()
    other(open, { tab: 'slow', takes: false })
    expect(await handOff('/orders/o1', { ...quick, open })).toBeNull()
    expect(ends.size).toBe(1)
  })

  it('stops when the page goes away', async () => {
    const { open } = bus()
    other(open, { tab: 't' })
    const stop = new AbortController()
    const asked = handOff('/orders/o1', { ...quick, open, signal: stop.signal })
    stop.abort()
    expect(await asked).toBeNull()
  })
})

describe('takeHandoffs', () => {
  function asker(open: () => ChannelLike) {
    const got: any[] = []
    const ch = open()
    ch.onmessage = ({ data }) => got.push(data)
    return { got, send: (m: unknown) => ch.postMessage(m) }
  }

  it('answers with whether it is free, and shows the page when chosen', () => {
    window.history.replaceState({}, '', '/products')
    const { open } = bus()
    const navigate = vi.fn()
    const stop = takeHandoffs(navigate, { open })
    const a = asker(open)
    a.send({ kind: 'ask', id: 'r1' })
    expect(a.got).toEqual([expect.objectContaining({ kind: 'here', id: 'r1', app: false, busy: false })])
    expect(a.got[0].seen).toBeGreaterThan(0)
    const tab = a.got[0].tab
    a.send({ kind: 'go', id: 'r1', tab: 'someone-else', to: '/orders/o1' })
    expect(navigate).not.toHaveBeenCalled()
    a.send({ kind: 'go', id: 'r1', tab, to: '/orders/o1' })
    expect(navigate).toHaveBeenCalledWith('/orders/o1')
    expect(a.got[1]).toEqual({ kind: 'taken', id: 'r1', tab })
    stop()
  })

  it('never takes another site, and keeps quiet on the hand-over and sign-in pages', () => {
    window.history.replaceState({}, '', '/products')
    const { open } = bus()
    const navigate = vi.fn()
    const stop = takeHandoffs(navigate, { open })
    const a = asker(open)
    a.send({ kind: 'ask', id: 'r1' })
    a.send({ kind: 'go', id: 'r1', tab: a.got[0].tab, to: '//evil.example/x' })
    expect(navigate).not.toHaveBeenCalled()

    for (const path of ['/open', '/login']) {
      window.history.replaceState({}, '', path)
      const b = asker(open)
      b.send({ kind: 'ask', id: `r-${path}` })
      expect(b.got).toEqual([])
    }
    stop()
  })

  it('says it is busy with unsaved work, and then will not leave it', () => {
    window.history.replaceState({}, '', '/products/p1/edit')
    work.unsaved = true
    const { open } = bus()
    const navigate = vi.fn()
    const stop = takeHandoffs(navigate, { open })
    const a = asker(open)
    a.send({ kind: 'ask', id: 'r1' })
    expect(a.got[0].busy).toBe(true)
    a.send({ kind: 'go', id: 'r1', tab: a.got[0].tab, to: '/orders/o1' })
    expect(navigate).not.toHaveBeenCalled()
    stop()
  })

  it('counts a page somebody worked on as busy, though it has no guard against leaving', () => {
    window.history.replaceState({}, '', '/orders/12')
    work.used = true
    const { open } = bus()
    const navigate = vi.fn()
    const stop = takeHandoffs(navigate, { open })
    const a = asker(open)
    a.send({ kind: 'ask', id: 'r1' })
    expect(a.got[0].busy).toBe(true)
    a.send({ kind: 'go', id: 'r1', tab: a.got[0].tab, to: '/orders/99' })
    expect(navigate).not.toHaveBeenCalled()
    stop()
  })

  it('works with handOff end to end', async () => {
    window.history.replaceState({}, '', '/home')
    const { open } = bus()
    const navigate = vi.fn()
    const stop = takeHandoffs(navigate, { open })
    expect(await handOff('/orders/o1?tab=items', { ...quick, open })).toEqual(expect.objectContaining({ by: 'tab' }))
    expect(navigate).toHaveBeenCalledWith('/orders/o1?tab=items')
    stop()
  })
})

describe('inApp', () => {
  it('tells the installed app window from a browser tab', () => {
    const real = window.matchMedia
    window.matchMedia = vi.fn((q: string) => ({ matches: q.includes('standalone') }) as MediaQueryList)
    expect(inApp()).toBe(true)
    window.matchMedia = vi.fn(() => ({ matches: false }) as unknown as MediaQueryList)
    expect(inApp()).toBe(false)
    window.matchMedia = real
  })
})
