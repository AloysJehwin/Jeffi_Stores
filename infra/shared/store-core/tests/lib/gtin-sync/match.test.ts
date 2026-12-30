import { describe, it, expect, vi } from 'vitest'
import { matchUnit, type MatchDeps } from '@/lib/gtin-sync/match'
import type { Unit } from '@/lib/gtin-sync/types'

const EAN = '4006381333931'
const item = (o: any = {}) => ({
  asin: o.asin ?? 'B0AAA',
  summaries: [{ itemName: o.title ?? 'Bosch GSR 120-LI Drill', brand: o.brand ?? 'Bosch' }],
  attributes: { part_number: [{ value: o.part ?? 'GSR120LI' }] },
  identifiers: [{ identifiers: o.noEan ? [] : [{ identifierType: 'EAN', identifier: o.ean ?? EAN }] }],
})
const unit = (o: Partial<Unit> = {}): Unit => ({ key: 'k', level: 'variant', unitId: 'u1', productId: 'p1', variantId: 'u1', subVariantId: null, sku: 'BOS-GSR', productName: 'Bosch GSR 120-LI Drill', label: '', brandId: 'b1', brand: 'Bosch', part: 'GSR 120-LI', gtin: null, gtinSource: null, asin: null, ...o })
const deps = (items: any[], o: Partial<MatchDeps> = {}): MatchDeps => ({ search: vi.fn(async () => items), prefixStatus: () => 'trusted', holders: async () => [], claimed: new Map(), ...o })

describe('matchUnit', () => {
  it('saves the ASIN and the EAN for one same-brand part-number match under a trusted prefix', async () => {
    const d = await matchUnit(unit(), deps([item()]))
    expect(d.outcome).toBe('safe')
    expect(d.save).toMatchObject({ asin: 'B0AAA', asinMatch: 'part_number', gtin: EAN, confidence: 'part_number' })
  })
  it('saves only the ASIN when the prefix is undecided, and records the prefix', async () => {
    const d = await matchUnit(unit(), deps([item()], { prefixStatus: () => null }))
    expect(d.save.gtin).toBeUndefined()
    expect(d.save.asin).toBe('B0AAA')
    expect(d.prefix?.prefix).toBe('4006381')
  })
  it('never saves the EAN under a rejected prefix', async () => {
    const d = await matchUnit(unit(), deps([item()], { prefixStatus: () => 'rejected' }))
    expect(d.save.gtin).toBeUndefined()
    expect(d.prefix).toBeUndefined()
  })
  it('does not save when two results share the part number', async () => {
    const d = await matchUnit(unit(), deps([item(), item({ asin: 'B0BBB' })]))
    expect(d.save.asin).toBeUndefined()
  })
  it('never overwrites a GTIN: a different EAN on Amazon becomes a conflict candidate', async () => {
    const d = await matchUnit(unit({ gtin: '5901234123457' }), deps([item()]))
    expect(d.save.gtin).toBeUndefined()
    expect(d.candidates[0].reason).toBe('conflict')
    expect(d.outcome).toBe('review')
  })
  it('gives both units a duplicate candidate when the EAN is already held', async () => {
    const other = { level: 'variant' as const, unitId: 'u2', productId: 'p1' }
    const d = await matchUnit(unit(), deps([item()], { holders: async () => [other] }))
    expect(d.save.gtin).toBeUndefined()
    expect(d.candidates.map(c => c.reason)).toEqual(['duplicate', 'duplicate'])
    expect(d.candidates.map(c => c.unit.unitId).sort()).toEqual(['u1', 'u2'])
  })
  it('puts name matches only into candidates, at most 3', async () => {
    const many = ['A', 'B', 'C', 'D'].map(x => item({ asin: `B0${x}`, part: 'OTHER', title: 'Bosch GSR 120-LI Drill' }))
    const d = await matchUnit(unit({ part: null }), deps(many))
    expect(d.save).toEqual({})
    expect(d.candidates).toHaveLength(3)
    expect(d.candidates[0].reason).toBe('name_match')
  })
})
