import { describe, expect, it, vi } from 'vitest'
import { buildWhere, normalizeQuery, valuesQuery } from '@jeffi/list-filters'

vi.mock('@/lib/filters/outreach-access', () => ({ assertOutreachAccess: vi.fn(async () => {}) }))

import { OUTREACH_CONTACTS_ENTITY } from '@/lib/filters/entities/outreach-contacts'

const where = (qs: string) => buildWhere(OUTREACH_CONTACTS_ENTITY, normalizeQuery(OUTREACH_CONTACTS_ENTITY, new URLSearchParams(qs)), 1)

describe('outreach contacts: flag filters', () => {
  it('match a ready-made flag on its latest value, and drop a value it does not have', () => {
    const w = where('flag_interest=interested|partially_interested|bogus&flag_mood=angry')
    expect(w.conditions).toEqual(["c.flags->'interest'->>'value' IN ($1, $2)", "c.flags->'mood'->>'value' IN ($3)"])
    expect(w.params).toEqual(['interested', 'partially_interested', 'angry'])
  })

  it('find every other flag by name and value, with value help', () => {
    const w = where('flag_other=Budget: High')
    expect(w.conditions[0]).toContain('EXISTS (SELECT 1 FROM jsonb_each(c.flags) f WHERE NOT (')
    expect(w.params).toEqual(['Budget: High'])
    expect(valuesQuery(OUTREACH_CONTACTS_ENTITY, 'flag_other', {})!.sql).toContain('jsonb_each(c.flags) f')
    expect(valuesQuery(OUTREACH_CONTACTS_ENTITY, 'flag_interest', {})).toBeNull()
  })
})
