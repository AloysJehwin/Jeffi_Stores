import { describe, it, expect } from 'vitest'
import { emptyDoc, insertBlock, type PageDoc } from '@jeffi/site-blocks'
import { feedAutoLoads, feedBands, firstFeedShapes, homeFeedConfig } from '@/lib/catalog/home-feed-config'
import { mixSeed, mixed, nextSlot, planFeed, readCursor, type FeedSlot } from '@/lib/catalog/home-feed'
import { feedBlockOf, keepFeedBlock, pageHasFeed, withFeedBlock } from '@/lib/site/feed-block'

const slot = (kind: FeedSlot['kind'], n = 0): FeedSlot => ({ key: `${kind}:${n}`, kind })

describe('homeFeedConfig', () => {
  it('reads nothing saved as the built-in feed', () => {
    const c = homeFeedConfig(null)
    expect(c).toMatchObject({ rowSize: 12, rowsPerLoad: 3, loading: 'mixed', autoLoads: 8, maxRows: 120, repeat: false, browseAll: true })
    expect(c.kinds[0]).toBe('best')
    expect(c.bands).toEqual([299, 499, 999, 1999, 4999])
    expect(firstFeedShapes(c)).toEqual(['products', 'products', 'products'])
  })

  it('keeps the saved order, drops switched-off and unknown kinds, and holds numbers to their limits', () => {
    const c = homeFeedConfig({ config: { order: ['tiles', 'nope', 'brands'], off: ['best'], rowSize: 99, rowsPerLoad: 2, loading: 'button', productOrder: 'x' } })
    expect(c.kinds.slice(0, 2)).toEqual(['tiles', 'brands'])
    expect(c.kinds).not.toContain('best')
    expect(c.kinds).toHaveLength(10)
    expect([c.rowSize, c.productOrder, feedAutoLoads(c)]).toEqual([20, 'fixed', 1])
    expect(firstFeedShapes(c)).toEqual(['tiles', 'brands'])
    expect(feedAutoLoads(homeFeedConfig({ config: { loading: 'auto' } }))).toBeNull()
  })

  it('cleans price limits', () => {
    expect(feedBands('₹1999, 499 499;0 -5x')).toEqual([5, 499, 1999])
  })
})

describe('the plan', () => {
  it('takes one row of each kind in turn, in the owner\'s order', () => {
    const queues = { best: [slot('best')], category: [slot('category'), slot('category', 1)], price: [slot('price'), slot('price', 1)] }
    expect(planFeed(queues, ['price', 'category']).map(s => s.key)).toEqual(['price:0', 'category:0', 'price:1', 'category:1'])
  })

  it('avoids the same kind twice running unless nothing else is left', () => {
    const plan = [slot('category'), slot('category', 1), slot('price')]
    expect(nextSlot(plan, new Set(['category:0']), 'category')?.key).toBe('price:0')
    expect(nextSlot(plan, new Set(['category:0', 'price:0']), 'category')?.key).toBe('category:1')
  })

  it('mixes the same way for the same seed, and by the day in India', () => {
    const list = Array.from({ length: 20 }, (_, i) => i)
    expect(mixed(list, null, 'a')).toEqual(list)
    expect(mixed(list, 7, 'a')).toEqual(mixed(list, 7, 'a'))
    expect(mixed(list, 7, 'a')).not.toEqual(mixed(list, 8, 'a'))
    expect([...mixed(list, 7, 'a')].sort((a, b) => a - b)).toEqual(list)
    // 18:29 and 18:31 UTC are either side of midnight in India.
    const before = Date.UTC(2026, 11, 19, 18, 29)
    expect(mixSeed('daily', 5, before + 120_000)).toBe(mixSeed('daily', 5, before)! + 1)
    expect([mixSeed('visit', 5), mixSeed('fixed', 5)]).toEqual([5, null])
  })

  it('reads a cursor from the browser with care', () => {
    expect(readCursor({ seed: -1, round: 'x', drawn: 9999 })).toMatchObject({ seed: null, round: 0, drawn: 120 })
  })
})

describe('the feed block', () => {
  const home = { audience: 'store', surface: 'web', page: 'home' } as const
  const page = (...blocks: { id: string; type: string; hidden?: boolean }[]): PageDoc =>
    blocks.reduce((d, b) => insertBlock(d, { id: b.id, type: b.type, v: 1, props: {}, ...(b.hidden ? { visibility: { hidden: true } } : {}) }), emptyDoc())

  it('is on the store\'s web homepages only', () => {
    expect(pageHasFeed(home)).toBe(true)
    expect([pageHasFeed({ ...home, surface: 'app' }), pageHasFeed({ ...home, audience: 'business' }), pageHasFeed({ ...home, page: 'about' })]).toEqual([false, false, false])
    expect(feedBlockOf(withFeedBlock(page(), { ...home, page: 'about' }, true))).toBeUndefined()
  })

  it('goes last on a page without one, hidden while the store has it off', () => {
    const doc = withFeedBlock(page({ id: 'a', type: 'hero' }), home, false)
    expect(doc.order).toEqual(['a', 'home_feed'])
    expect(feedBlockOf(doc)?.visibility?.hidden).toBe(true)
    expect(withFeedBlock(doc, home, true)).toEqual(doc)
  })

  it('carries over to a rebuilt page, and stays one block under one id', () => {
    const before = page({ id: 'home_feed', type: 'home_feed', hidden: true })
    expect(feedBlockOf(keepFeedBlock(page({ id: 'b', type: 'hero' }), before))?.visibility?.hidden).toBe(true)
    expect(keepFeedBlock(page({ id: 'b', type: 'hero' })).order).toEqual(['b'])
    expect(keepFeedBlock(page({ id: 'x', type: 'home_feed' }, { id: 'b', type: 'hero' }, { id: 'y', type: 'home_feed' })).order).toEqual(['home_feed', 'b'])
  })
})
