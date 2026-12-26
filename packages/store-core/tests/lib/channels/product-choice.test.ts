// The gate every push asks: the nearest choice counts, and what nobody decided about follows the channel's rule.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const db = vi.hoisted(() => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)

import { listedPart, loadProductGate } from '@/lib/channels/product-choice'
import { isProductChannel, PRODUCT_CHANNELS, productChannel } from '@/lib/channels/product-channels'
import { CHANNEL_INFO } from '@/lib/channels/types'

const texts = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../i18n/messages/en/admin.marketing.json'), 'utf8'))

const row = (product_id: string | null, listed: boolean, variant_id: string | null = null, sub_variant_id: string | null = null) => ({ product_id, variant_id, sub_variant_id, listed })
const gateOf = (...rows: ReturnType<typeof row>[]) => {
  db.queryMany.mockResolvedValue(rows)
  return loadProductGate('amazon')
}

beforeEach(() => vi.clearAllMocks())

describe('loadProductGate', () => {
  it('lets everything through while nobody has chosen', async () => {
    const gate = await gateOf()
    expect([gate.allows('p'), gate.allows('p', 'v'), gate.allows('p', 'v', 's')]).toEqual([true, true, true])
    expect(db.queryMany).toHaveBeenCalledTimes(1)
    expect(db.queryMany.mock.calls[0][1]).toEqual(['amazon', null, 'amazon_new_products'])
  })

  it('counts the choice that is nearest to the unit', async () => {
    const gate = await gateOf(row('p', false), row('p', true, 'v'), row('p', false, 'v', 's'))
    expect([gate.allows('p'), gate.allows('p', 'other')]).toEqual([false, false])
    expect([gate.allows('p', 'v'), gate.allows('p', 'v', 'other'), gate.allows('p', 'v', 's')]).toEqual([true, true, false])
  })

  it('follows the rule for new products', async () => {
    const gate = await gateOf(row(null, false), row('p', true))
    expect([gate.allows('p', 'v'), gate.allows('new'), gate.allows('new', 'v')]).toEqual([true, false, false])
  })

  it('fails as a whole: a push must not run without its gate', async () => {
    db.queryMany.mockRejectedValue(new Error('down'))
    await expect(loadProductGate('amazon')).rejects.toThrow('down')
  })
})

describe('listedPart', () => {
  const product = { id: 'p', has_variants: true, product_variants: [{ id: 'a' }, { id: 'b' }] }

  it('is the same row when all of it is listed', async () => {
    expect(listedPart(product, await gateOf())).toBe(product)
  })
  it('keeps the options that are listed', async () => {
    expect(listedPart(product, await gateOf(row('p', false), row('p', true, 'b')))).toEqual({ ...product, product_variants: [{ id: 'b' }] })
  })
  it('is nothing when the product is off, with options or without', async () => {
    const gate = await gateOf(row('p', false))
    expect([listedPart(product, gate), listedPart({ id: 'p' }, gate), listedPart({ id: 'p', has_variants: false, product_variants: [{ id: 'old' }] }, gate)]).toEqual([null, null, null])
  })
})

describe('the channels with a choice', () => {
  it('each has its page and scopes', () => {
    for (const c of PRODUCT_CHANNELS) expect(productChannel(c)).toMatchObject({ path: CHANNEL_INFO[c].path, readScope: CHANNEL_INFO[c].readScope, writeScope: expect.stringMatching(/:write$/) })
    expect([isProductChannel('amazon'), isProductChannel('toString'), isProductChannel(null)]).toEqual([true, false, false])
  })

  it('takes in the sales channels of the description on the shared routes', () => {
    expect(productChannel('ebay')).toEqual({ name: 'eBay', writeScope: 'ebay:write', subOptions: true, off: 'stock', path: '/channels/ebay', readScope: 'ebay:read' })
  })

  it('each says in words what taking a product off does: its stock goes to 0 where nothing else is said', () => {
    const offs = PRODUCT_CHANNELS.map(c => productChannel(c).off)
    expect(offs.filter(off => !texts.channelProducts.off[off])).toEqual([])
    expect([productChannel('amazon').off, productChannel('flipkart').off, productChannel('ajio').off, productChannel('gmc').off]).toEqual(['stock', 'inactive', 'file', 'feed'])
  })
})
