import { describe, it, expect, vi, beforeEach } from 'vitest'

const ready = vi.hoisted(() => ({ waiting: vi.fn(async () => ({ not_sent: ['p1'], blocked: ['p2'] })) }))
vi.mock('@/lib/channels/product-ready', () => ({ waitingProducts: ready.waiting }))

import { buildWhere, normalizeQuery } from '@jeffi/list-filters'
import { PRODUCT_CHANNELS } from '@/lib/channels/product-channels'
import { getExport } from '@/lib/export/registry'
import { channelOfList, channelProductFields } from '@/lib/filters/fields/channel-products'
import { productFields } from '@/lib/filters/fields/products'
import { getEntity } from '@/lib/filters/registry'
import { filterContext } from '@/lib/filters/run'

const list = (channel: string) => getEntity(`${channel}.products`)!
const where = (channel: string, params: Record<string, string>, ctx?: Record<string, unknown>) =>
  buildWhere(list(channel), normalizeQuery(list(channel), new URLSearchParams(params)), 1, { ctx })

beforeEach(() => {
  ready.waiting.mockClear()
})

describe('the sales channels as filters of the product list', () => {
  it('are on or not on, one for each channel the viewer may see', () => {
    const names = (channels: Parameters<typeof productFields>[4]) => productFields([], [], [], true, channels).filter(f => f.section === 'Sales channels')
    expect(names([])).toEqual([])
    expect(names(['amazon', 'gmc']).map(f => [f.name, f.label, f.options?.map(o => o.label)])).toEqual([
      ['on_amazon', 'On Amazon', ['Listed', 'Not listed']],
      ['on_gmc', 'On Google', ['Listed', 'Not listed']],
    ])
  })

  it('work in every list made of the products, together with the others', () => {
    for (const key of ['products', 'amazon.products']) {
      const entity = getEntity(key)!
      const q = normalizeQuery(entity, new URLSearchParams({ on_flipkart: 'true', on_gmc: 'false', on_myntra: 'maybe', on_nowhere: 'true', stock: 'low' }))
      expect(q).toEqual({ on_flipkart: 'true', on_gmc: 'false', stock: 'low' })
      const own = buildWhere(entity, q, 1).conditions.filter(c => /channel_products/.test(c))
      expect(own).toHaveLength(2)
      expect(own[0]).toMatch(/^\([^]* AND EXISTS[^]*'flipkart'/)
      expect(own[1]).toMatch(/^NOT \([^]* AND EXISTS[^]*'gmc'/)
    }
  })
})

describe('the products of a sales channel as a list', () => {
  it('every channel the store chooses products for has one, with an export, for who may read both', () => {
    for (const c of PRODUCT_CHANNELS) {
      expect(channelOfList(list(c).key)).toBe(c)
      expect(list(c).alsoScopes).toEqual(['products:read'])
      expect(getExport(`${c}.products`)).toMatchObject({ alsoScopes: ['products:read'], scope: list(c).scope })
    }
    expect(list('gmc').scope).toBe('merchant_sync:read')
    expect(channelOfList('products')).toBeNull()
    expect(channelOfList('razorpay.products')).toBeNull()
  })

  it('takes the filters of the product list and its own two, and drops the rest', () => {
    const q = normalizeQuery(list('amazon'), new URLSearchParams({ search: 'drill', stock: 'low', listed: 'true', state: 'live,nonsense|blocked', page: '2', price_min: '10' }))
    expect(q).toEqual({ search: 'drill', stock: 'low', price_min: '10', listed: 'true', state: 'live|blocked' })
    const w = where('amazon', { stock: 'low', listed: 'false' })
    expect(w.conditions).toHaveLength(4)
    expect(w.conditions).toEqual(expect.arrayContaining(['p.is_draft = false', 'NOT COALESCE(p.is_digital, false)', 'p.stock_status = ANY($1::text[])']))
    expect(w.params).toEqual([['Low Stock']])
    expect(w.conditions[3]).toMatch(/^NOT EXISTS/)
  })

  it('asks the channel’s checks only when just one of the two waiting states is wanted', async () => {
    const context = (state: string) => filterContext(list('flipkart'), { state })
    expect(await context('live|problem')).toEqual({})
    expect(await context('not_sent|blocked')).toEqual({})
    expect(ready.waiting).not.toHaveBeenCalled()
    expect(await context('blocked')).toEqual({ waiting: ['p2'] })
    expect(await context('live|not_sent')).toEqual({ waiting: ['p1'] })

    expect(where('flipkart', { state: 'blocked' }, { waiting: ['p2'] }).params).toEqual([['p2']])
    // Without them (hasFilters) it is every product that waits.
    expect(where('flipkart', { state: 'blocked' }).params).toEqual([])
  })

  it('Meta says nothing about a product there, so there is no state to filter or export', async () => {
    expect(channelProductFields('meta_ads').map(f => f.name)).toEqual(['listed'])
    expect(where('meta_ads', { state: 'live' }).conditions).toHaveLength(2)
    expect(await filterContext(list('meta_ads'), { state: 'blocked' })).toEqual({})
    expect(getExport('meta_ads.products')!.columns.map(c => c.key)).not.toContain('state')
    expect(getExport('amazon.products')!.columns.slice(0, 5).map(c => c.label)).toEqual(['Name', 'SKU', 'On Amazon', 'State on Amazon', 'Problem'])
  })
})
