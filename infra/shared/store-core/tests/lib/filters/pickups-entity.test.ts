import { describe, it, expect } from 'vitest'
import { buildWhere, normalizeQuery } from '@jeffi/list-filters'
import { PICKUPS_ENTITY } from '@/lib/filters/entities/pickups'

const where = (qs: string) => {
  const q = normalizeQuery(PICKUPS_ENTITY, new URLSearchParams(qs))
  return { q, w: buildWhere(PICKUPS_ENTITY, q, 1) }
}

describe('pickups entity', () => {
  it('has no conditions without filters', () => {
    expect(where('').w.where).toBe('')
  })

  it('keeps only known statuses and filters cancelled by cancelled_at', () => {
    const { q, w } = where('status=cancelled,bogus')
    expect(q.status).toBe('cancelled')
    expect(w.where).toContain('r.cancelled_at IS NOT NULL')
    expect(w.params).toContain('cancelled')
  })

  it('binds an AWB pattern with wildcards escaped', () => {
    const { w } = where('awb=12_3%')
    expect(w.where).toContain('unnest(r.awbs)')
    expect(w.params).toEqual(['%12\\_3\\%%'])
  })

  it('searches the pickup id and its AWBs', () => {
    const { w } = where('search=PK1')
    expect(w.where).toContain('r.pickup_id ILIKE $1')
    expect(w.where).toContain('unnest(r.awbs)')
    expect(w.params).toEqual(['%PK1%'])
  })

  it('filters the pickup date range on the date column', () => {
    const { w } = where('from=2026-12-01&to=2026-12-05')
    expect(w.where).toContain('r.pickup_date')
    expect(w.params).toEqual(expect.arrayContaining(['2026-12-01', '2026-12-05']))
  })
})
