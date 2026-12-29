import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// A fault in the browser goes to our log once, under the reference the person is shown: the server's digest when the
// server failed, else one made for it. No query string and no page content go with it.

async function load() {
  vi.resetModules()
  return import('@/lib/client/fault-report')
}

let beacon: ReturnType<typeof vi.fn>
const sentBodies = async () => Promise.all(beacon.mock.calls.map(c => (c[1] as Blob).text().then(t => JSON.parse(t))))

beforeEach(() => {
  beacon = vi.fn(() => true)
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: beacon })
  window.history.replaceState({}, '', '/admin/orders/42?tab=items')
})
afterEach(() => {
  delete (navigator as { sendBeacon?: unknown }).sendBeacon
  vi.unstubAllGlobals()
})

describe('faultRef', () => {
  it("is the server's digest when there is one", async () => {
    const { faultRef } = await load()
    expect(faultRef(Object.assign(new Error('x'), { digest: '2754391877@E394' }))).toBe('2754391877@E394')
  })

  it('is made once per fault, short and readable', async () => {
    const { faultRef } = await load()
    const a = new Error('a')
    const ref = faultRef(a)
    expect(ref).toMatch(/^C-[A-Z0-9]{6}$/)
    expect(faultRef(a)).toBe(ref)
    expect(faultRef(new Error('b'))).not.toBe(ref)
    expect(faultRef('a string')).toMatch(/^C-[A-Z0-9]{6}$/)
  })

  it('still varies without crypto', async () => {
    vi.stubGlobal('crypto', undefined)
    const { faultRef } = await load()
    const refs = new Set(Array.from({ length: 20 }, () => faultRef(new Error('x'))))
    expect(refs.size).toBeGreaterThan(1)
  })
})

describe('faultPayload', () => {
  it('carries the error and the path, without the query string, cut to size', async () => {
    const { faultPayload } = await load()
    const err = Object.assign(new TypeError('m'.repeat(900)), { stack: 's'.repeat(5000) })
    const p = faultPayload(err, 'window', 'C-ABC123')
    expect(p).toMatchObject({ ref: 'C-ABC123', kind: 'window', name: 'TypeError', path: '/admin/orders/42' })
    expect(p.message).toHaveLength(500)
    expect(p.stack).toHaveLength(3000)
  })

  it('takes a thrown string as the message', async () => {
    const { faultPayload } = await load()
    expect(faultPayload('plain words', 'rejection', 'C-ABC123').message).toBe('plain words')
  })
})

describe('reportFault', () => {
  it('sends a fault once, as a beacon to our own address', async () => {
    const { reportFault, FAULT_ENDPOINT } = await load()
    const err = new Error('boom')
    const ref = reportFault(err, 'boundary')
    reportFault(err, 'boundary', ref)
    expect(beacon).toHaveBeenCalledTimes(1)
    expect(beacon.mock.calls[0][0]).toBe(FAULT_ENDPOINT)
    expect((await sentBodies())[0]).toMatchObject({ ref, kind: 'boundary', message: 'boom' })
  })

  it('sends at most five from one page', async () => {
    const { reportFault } = await load()
    for (let i = 0; i < 8; i++) reportFault(new Error(`e${i}`), 'window')
    expect(beacon).toHaveBeenCalledTimes(5)
  })

  it('falls back to a kept-alive request when the beacon is refused', async () => {
    beacon.mockReturnValue(false)
    const fetch = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    const { reportFault, FAULT_ENDPOINT } = await load()
    reportFault(new Error('x'), 'rejection')
    expect(fetch).toHaveBeenCalledWith(FAULT_ENDPOINT, expect.objectContaining({ method: 'POST', keepalive: true }))
  })

  it('never adds a fault of its own', async () => {
    beacon.mockImplementation(() => {
      throw new Error('beacon broken')
    })
    const { reportFault } = await load()
    expect(() => reportFault(new Error('x'), 'window')).not.toThrow()
  })
})
