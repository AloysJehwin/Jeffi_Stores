// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  class PreviewError extends Error {
    constructor(readonly code: string) {
      super(code)
    }
  }
  return { PreviewError, make: vi.fn(), previewFor: vi.fn() }
})
vi.mock('@controller/lib/store-preview/store', () => ({ PreviewError: h.PreviewError, makePreview: h.make, previewFor: h.previewFor }))
vi.mock('@/lib/google-ads/ecom-presets', () => ({ ecomOrigin: () => 'https://ecom.example.test' }))

import { REMINDERS_MAX, nextReminder, previewFromWords, previewStanding } from '@controller/lib/store-preview/words'

const SENT = '2027-01-05T06:00:00.000Z'
const ENDS = '2027-02-04T06:00:00.000Z'

beforeEach(() => {
  h.make.mockReset().mockResolvedValue({ id: 'p1', token: 'T'.repeat(22), filling: true, expiresAt: ENDS })
  h.previewFor.mockReset()
})

describe('a preview from words', () => {
  it('reads the trade and what sells, and answers with the full link', async () => {
    const r = await previewFromWords(
      { name: 'Sri Lakshmi', category: 'Textile shop', city: 'Madurai', language: 'ta', sells: ['cotton  sarees', 'silk saree 4500', ' '], source: 'contact', sourceRef: 'c1' },
      'call'
    )
    expect(r).toEqual({ ok: true, url: `https://ecom.example.test/store-preview/${'T'.repeat(22)}`, token: 'T'.repeat(22), ownProducts: 2, expiresAt: ENDS })
    const [input, actor] = h.make.mock.calls[0]
    expect(actor).toBe('call')
    expect(input).toMatchObject({ name: 'Sri Lakshmi', trade: 'clothes', country: 'IN', city: 'Madurai', language: 'ta', source: 'contact', sourceRef: 'c1' })
    expect(input.products.map((p: { name: string }) => p.name)).toEqual(['Cotton sarees', 'Silk saree'])
    expect(input.products[1].price).toBe(4500)
    expect(input.products[0].price).toBeFalsy()
  })

  it('takes the trade from what they sell when the category tells nothing', async () => {
    await previewFromWords({ name: 'Murugan Enterprises', category: 'Shop', sells: ['steel vessels'] }, 'call')
    expect(h.make.mock.calls[0][0].trade).toBe('home')
  })

  describe('told bit by bit', () => {
    const made = { trade: 'clothes', city: 'Madurai', country: 'IN', language: 'ta', theme: 'glass.mint', logo: undefined, colours: '#7b1e3a', products: [{ name: 'Cotton sarees', price: 1200 }, { name: 'Dhotis', price: 450 }] }
    const again = async (w: object) => {
      h.previewFor.mockResolvedValueOnce({ state: 'opened', made })
      const r = await previewFromWords({ name: 'Sri Lakshmi', category: 'Shop', source: 'contact', sourceRef: 'c1', ...w }, 'call')
      return { r, input: h.make.mock.calls[0][0] }
    }

    it('adds products to those told before, and takes a product told again anew', async () => {
      const { r, input } = await again({ sells: ['cotton saree 899', 'silk saree'] })
      expect(input.products).toEqual([{ name: 'Cotton saree', price: 899 }, { name: 'Dhotis', price: 450 }, { name: 'Silk saree' }])
      expect(r).toMatchObject({ ok: true, ownProducts: 3 })
      // Nothing else changes under the owner's eyes.
      expect(input).toMatchObject({ trade: 'clothes', city: 'Madurai', language: 'ta', theme: 'glass.mint', colours: '#7b1e3a' })
    })

    it('a colour told later leaves the products alone and lets the design suit it', async () => {
      const { input } = await again({ colours: 'green' })
      expect(input.products).toHaveLength(2)
      expect(input).toMatchObject({ colours: 'green', theme: null })
    })

    it('another trade gets a design of its own', async () => {
      expect((await again({ category: 'Footwear' })).input).toMatchObject({ trade: 'shoes', theme: null })
    })
  })

  it('makes none when nobody can tell what they sell', async () => {
    expect(await previewFromWords({ name: 'Murugan Enterprises', category: 'Shop' }, 'call')).toEqual({ ok: false, error: 'trade' })
    expect(h.make).not.toHaveBeenCalled()
  })

  it('says why it was refused, and does not swallow a fault', async () => {
    h.make.mockRejectedValueOnce(new h.PreviewError('removed'))
    expect(await previewFromWords({ name: 'Meena Books', category: 'books' }, 'call')).toEqual({ ok: false, error: 'removed' })
    h.make.mockRejectedValueOnce(new Error('database away'))
    await expect(previewFromWords({ name: 'Meena Books', category: 'books' }, 'call')).rejects.toThrow('database away')
  })
})

describe('the messages after the link', () => {
  const at = (state: 'made' | 'opened' | 'taken' | 'ended' | 'removed', reminders = 0, expiresAt = ENDS) => nextReminder({ state, reminders, sentAt: SENT, expiresAt })

  it('one after a day when nobody opened it, after three when somebody did, and a last one after a week', () => {
    expect(at('made')).toEqual({ kind: 'not_opened', at: '2027-01-06T06:00:00.000Z' })
    expect(at('opened')).toEqual({ kind: 'opened', at: '2027-01-08T06:00:00.000Z' })
    expect(at('made', 1)).toEqual({ kind: 'last', at: '2027-01-12T06:00:00.000Z' })
    expect(at('opened', 1)).toEqual({ kind: 'last', at: '2027-01-12T06:00:00.000Z' })
  })

  it('no more than the call announced, and none after a yes, a no or the end', () => {
    expect(REMINDERS_MAX).toBe(2)
    expect(at('opened', 2)).toBeNull()
    for (const s of ['taken', 'ended', 'removed'] as const) expect(at(s)).toBeNull()
    expect(at('made', 1, '2027-01-10T06:00:00.000Z')).toBeNull()
  })
})

describe('where a preview stands', () => {
  const ref = { source: 'contact', sourceRef: 'c1' }

  it('tells the state, the link while it works, and the next message', async () => {
    h.previewFor.mockResolvedValueOnce({ state: 'opened', token: 'abc', opened: 3, expiresAt: ENDS })
    expect(await previewStanding({ ...ref, sentAt: SENT })).toEqual({
      state: 'opened', url: 'https://ecom.example.test/store-preview/abc', opened: 3, expiresAt: ENDS, reminder: { kind: 'opened', at: '2027-01-08T06:00:00.000Z' },
    })
    expect(h.previewFor).toHaveBeenCalledWith('contact', 'c1')
  })

  it('no link and no message once it was removed, and none planned before the link went out', async () => {
    h.previewFor.mockResolvedValueOnce({ state: 'removed', token: null, opened: 1, expiresAt: ENDS })
    expect(await previewStanding({ ...ref, sentAt: SENT })).toMatchObject({ state: 'removed', url: null, reminder: null })
    h.previewFor.mockResolvedValueOnce({ state: 'made', token: 'abc', opened: 0, expiresAt: ENDS })
    expect(await previewStanding(ref)).toMatchObject({ state: 'made', reminder: null })
    h.previewFor.mockResolvedValueOnce(null)
    expect(await previewStanding(ref)).toEqual({ state: 'none' })
  })
})
