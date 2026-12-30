import { describe, it, expect } from 'vitest'
import { expectedWeightGrams, istStamp, kgToGrams, looksLikeOrderCode, matchScan, photoStampLines, recommendBox, sealProblems, suggestBox, tallyLines } from '@/lib/packing/logic'
import { DEFAULT_SETTINGS } from '@/lib/packing/settings'
import type { PackItem } from '@/lib/packing/types'

const ev = (kind: any, orderItemId: string, quantity = 1, undoneAt: string | null = null) => ({ kind, orderItemId, quantity, undoneAt })
const item = (id: string, over: Partial<PackItem> = {}): PackItem => ({ id, productId: `p-${id}`, variantId: null, name: id, sku: id, variantName: null, imageUrl: null, qty: 2, serialized: false, batchTracked: false, bins: [], lengthCm: null, breadthCm: null, heightCm: null, weightGrams: null, ...over })

describe('tallyLines', () => {
  it('counts packed, short and damaged per line from events that still stand', () => {
    const t = tallyLines([{ id: 'a', qty: 3 }, { id: 'b', qty: 1 }], [ev('pack', 'a', 2), ev('pack', 'a', 1, '2026-01-01'), ev('damaged', 'a'), ev('short', 'b')])
    expect(t.lines[0]).toMatchObject({ packed: 2, damaged: 1, remaining: 1, done: false })
    expect(t.lines[1]).toMatchObject({ packed: 0, short: 1, done: false })
    expect(t.packed).toBe(2)
    expect(t.total).toBe(4)
    expect(t.complete).toBe(false)
  })

  it('subtracts an unpack and never goes below zero', () => {
    expect(tallyLines([{ id: 'a', qty: 2 }], [ev('pack', 'a', 1), ev('unpack', 'a', 3)]).lines[0].packed).toBe(0)
  })

  it('is complete only when every line is fully packed', () => {
    expect(tallyLines([{ id: 'a', qty: 1 }, { id: 'b', qty: 2 }], [ev('pack', 'a'), ev('pack', 'b', 2)]).complete).toBe(true)
    expect(tallyLines([], []).complete).toBe(false)
  })

  it('ignores a wrong item', () => {
    expect(tallyLines([{ id: 'a', qty: 1 }], [{ kind: 'wrong_item', orderItemId: null, quantity: 1, undoneAt: null }]).packed).toBe(0)
  })
})

describe('suggestBox', () => {
  const box = (id: string, l: number, b: number, h: number, extra: any = {}) => ({ id, lengthCm: l, breadthCm: b, heightCm: h, tareGrams: 100, maxWeightGrams: null, isActive: true, sortOrder: 0, ...extra })
  const things = [{ qty: 2, lengthCm: 10, breadthCm: 10, heightCm: 5, weightGrams: 300 }]

  it('picks the smallest box that holds the volume', () => {
    expect(suggestBox(things, [box('big', 40, 30, 20), box('small', 20, 15, 10), box('tiny', 10, 10, 5)])?.id).toBe('small')
  })

  it('skips an inactive box and one that is too light-rated', () => {
    expect(suggestBox(things, [box('off', 20, 15, 10, { isActive: false }), box('weak', 20, 15, 10, { maxWeightGrams: 500 }), box('ok', 30, 20, 10)])?.id).toBe('ok')
  })

  it('needs the longest side to fit', () => {
    expect(suggestBox([{ qty: 1, lengthCm: 50, breadthCm: 2, heightCm: 2, weightGrams: 10 }], [box('cube', 20, 20, 20), box('long', 60, 10, 10)])?.id).toBe('long')
  })

  it('returns null when nothing fits or there are no boxes', () => {
    expect(suggestBox(things, [box('tiny', 5, 5, 5)])).toBeNull()
    expect(suggestBox(things, [])).toBeNull()
  })

  it('still suggests the smallest box for items without dimensions', () => {
    expect(suggestBox([{ qty: 1, lengthCm: null, breadthCm: null, heightCm: null, weightGrams: null }], [box('b', 20, 20, 20), box('a', 10, 10, 10)])?.id).toBe('a')
  })
})

describe('sealProblems', () => {
  const full = tallyLines([{ id: 'a', qty: 2 }], [ev('pack', 'a', 2)])
  const codes = (s: Parameters<typeof sealProblems>[0], over = {}) => sealProblems(s, { ...DEFAULT_SETTINGS, ...over }).map(p => p.code)

  it('passes a complete box with a box and a weight', () => {
    expect(codes({ tally: full, packages: [{ boxId: 'b', weightGrams: 800, items: [] }], photoCount: 0 })).toEqual([])
  })

  it('blocks an incomplete tally, a missing box and a missing weight', () => {
    const part = tallyLines([{ id: 'a', qty: 2 }], [ev('pack', 'a')])
    expect(codes({ tally: part, packages: [{ boxId: null, weightGrams: null, items: [] }], photoCount: 0 })).toEqual(['incomplete', 'noBox', 'noWeight'])
    expect(codes({ tally: full, packages: [], photoCount: 0 })).toEqual(['noBox', 'noWeight'])
  })

  it('only asks for what the settings require', () => {
    expect(codes({ tally: full, packages: [], photoCount: 0 }, { requireBox: false, requireWeight: false })).toEqual([])
    expect(codes({ tally: full, packages: [{ boxId: 'b', weightGrams: 5, items: [] }], photoCount: 0 }, { requireSealedPhoto: true })).toEqual(['noPhoto'])
  })

  it('needs every packed unit assigned when there are several boxes', () => {
    const two = [{ boxId: 'b', weightGrams: 5, items: [{ orderItemId: 'a', qty: 1 }] }, { boxId: 'b', weightGrams: 5, items: [] }]
    expect(codes({ tally: full, packages: two, photoCount: 0 })).toEqual(['unassigned'])
    two[1].items.push({ orderItemId: 'a', qty: 1 })
    expect(codes({ tally: full, packages: two, photoCount: 0 })).toEqual([])
  })

  it('warns, without blocking, when the weight is far off', () => {
    const r = sealProblems({ tally: full, packages: [{ boxId: 'b', weightGrams: 2000, items: [] }], photoCount: 0, expectedGrams: 1000 }, DEFAULT_SETTINGS)
    expect(r).toEqual([{ code: 'weightOff', severity: 'warn' }])
  })
})

describe('expectedWeightGrams', () => {
  it('adds the packed item weights and the box tare, or null without item weights', () => {
    const items = [item('a', { weightGrams: 200 }), item('b')]
    const t = tallyLines([{ id: 'a', qty: 2 }, { id: 'b', qty: 1 }], [ev('pack', 'a', 2)])
    expect(expectedWeightGrams(items, t, { tareGrams: 150 })).toBe(550)
    expect(expectedWeightGrams([item('b')], t)).toBeNull()
  })
})

describe('matchScan', () => {
  const items = [item('a', { variantId: 'v1' }), item('b')]
  const t = (packedA = 0) => tallyLines([{ id: 'a', qty: 2 }, { id: 'b', qty: 2 }], packedA ? [ev('pack', 'a', packedA)] : [])

  it('matches the open line of the product', () => {
    expect(matchScan({ kind: 'product', item: { product_id: 'p-b' } }, items, t())).toEqual({ type: 'match', itemId: 'b' })
  })

  it('needs the same variant when the scan has one', () => {
    expect(matchScan({ kind: 'variant', item: { product_id: 'p-a', variant_id: 'v2' } }, items, t()).type).toBe('wrong')
    expect(matchScan({ kind: 'variant', item: { product_id: 'p-a', variant_id: 'v1' } }, items, t())).toEqual({ type: 'match', itemId: 'a' })
  })

  it('reports a full line and a wrong item', () => {
    expect(matchScan({ kind: 'product', item: { product_id: 'p-a' } }, items, t(2))).toEqual({ type: 'full', itemId: 'a' })
    expect(matchScan({ kind: 'product', item: { product_id: 'zzz' } }, items, t()).type).toBe('wrong')
    expect(matchScan({ kind: 'product' }, items, t()).type).toBe('wrong')
  })

  it('carries the serial or the lot into the match', () => {
    expect(matchScan({ kind: 'serial', serial: { serial_number: 'S1', product_id: 'p-b' } }, items, t())).toEqual({ type: 'match', itemId: 'b', serial: 'S1' })
    expect(matchScan({ kind: 'batch', item: { product_id: 'p-b', batch_id: 'bt1', lot_number: 'L9' } as any }, items, t())).toEqual({ type: 'match', itemId: 'b', batchId: 'bt1', lot: 'L9' })
  })
})

describe('looksLikeOrderCode', () => {
  it('recognises AWBs, order numbers and invoice numbers', () => {
    for (const c of ['123456789012', 'ORD-1042', 'INV/2026/0042', 'JS-2026-00017']) expect(looksLikeOrderCode(c)).toBe(true)
  })

  it('leaves product codes and bins alone', () => {
    for (const c of ['FL-TP-SND', 'A-01-B', 'tape', '12345']) expect(looksLikeOrderCode(c)).toBe(false)
  })
})

describe('photo stamp', () => {
  it('formats the time in IST', () => {
    expect(istStamp(new Date('2026-12-12T05:00:00Z'))).toMatch(/12 Dec 2026.*10:30 IST/)
    expect(istStamp(new Date('2026-12-12T05:00:00Z'), 'Europe/Berlin')).toBe('12 Dec 2026, 06:00 Berlin time')
  })

  it('writes the packer, order, AWB and weight into two lines', () => {
    const lines = photoStampLines({ at: new Date('2026-12-12T05:00:00Z'), packer: 'Pat', orderNumber: 'ORD-1', awb: '123', weightGrams: 1500 })
    expect(lines[0]).toContain('Pat')
    expect(lines[1]).toBe('Order ORD-1  |  AWB 123  |  1.50 kg')
  })

  it('calls the parcel number Tracking abroad', () => {
    expect(photoStampLines({ at: new Date(), packer: null, orderNumber: '1042', awb: '0034', isIndia: false })[1]).toBe('Order 1042  |  Tracking 0034')
  })

  it('leaves out what is not known', () => {
    expect(photoStampLines({ at: new Date(), packer: null, orderNumber: 'ORD-2' })[1]).toBe('Order ORD-2')
  })
})

it('converts kilograms to grams', () => expect(kgToGrams(1.234)).toBe(1234))

describe('recommendBox', () => {
  const b = (id: string, code: string | null, l: number, isActive = true) => ({ id, code, lengthCm: l, breadthCm: l, heightCm: l, tareGrams: 0, maxWeightGrams: null, isActive, sortOrder: 0 })
  const one = (packageType: string | null, qty = 1) => ({ lengthCm: 5, breadthCm: 5, heightCm: 5, weightGrams: 100, qty, packageType })

  it('picks the product\'s own package for a single unit, ignoring a smaller box that also fits', () => {
    const r = recommendBox([one('Drill_Box')], [b('tiny', null, 10), b('own', 'drill_box', 40)])
    expect(r).toMatchObject({ reason: 'own', box: { id: 'own' } })
  })

  it('falls back to the size fit for several units, mixed types, an inactive or missing package', () => {
    const boxes = [b('tiny', null, 10), b('own', 'drill_box', 40)]
    expect(recommendBox([one('drill_box', 2)], boxes)).toMatchObject({ reason: 'fit', box: { id: 'tiny' } })
    expect(recommendBox([one('drill_box'), one('other')], boxes)?.reason).toBe('fit')
    expect(recommendBox([one('drill_box')], [b('tiny', null, 10), b('own', 'drill_box', 40, false)])).toMatchObject({ reason: 'fit', box: { id: 'tiny' } })
    expect(recommendBox([one(null)], boxes)?.reason).toBe('fit')
  })
})
