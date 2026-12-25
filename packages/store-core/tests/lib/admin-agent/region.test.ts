import { describe, it, expect, vi } from 'vitest'

const region = vi.hoisted(() => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => region)

import { describeProp, onStoreClock, storeRegion, toolFor, withoutProp } from '@/lib/admin-agent/region'
import { countryLocale } from '@/lib/ai/prompt-locale'
import { INDIA_REGION } from '@jeffi/i18n'

describe('onStoreClock', () => {
  it("writes a time without a zone on the store's clock, a bare date at 9", () => {
    expect(onStoreClock('2026-12-24', 'Europe/Berlin')).toBe('2026-12-24T09:00:00+01:00')
    expect(onStoreClock('2027-07-01T14:30', 'Europe/Berlin')).toBe('2027-07-01T14:30:00+02:00')
    expect(onStoreClock('2027-01-05T08:15:00', 'America/New_York')).toBe('2027-01-05T08:15:00-05:00')
    expect(onStoreClock('2027-01-05', 'America/St_Johns')).toBe('2027-01-05T09:00:00-03:30')
    expect(new Date(onStoreClock('2027-07-01T14:30', 'Europe/Berlin')).toISOString()).toBe('2027-07-01T12:30:00.000Z')
  })

  it('gives back what it cannot read', () => {
    expect(onStoreClock('soon', 'Europe/Berlin')).toBe('soon')
    expect(onStoreClock('2027-01-05T08', 'Europe/Berlin')).toBe('2027-01-05T08')
    expect(onStoreClock('2027-01-05', 'Not/AZone')).toBe('2027-01-05')
  })
})

describe('toolFor', () => {
  const base = { name: 't', description: 'GST words', inputSchema: { type: 'object' as const, properties: { price: { type: 'number', description: 'rupees' } } }, mutating: false, handler: vi.fn() }

  it('keeps every tool as it is for India', () => {
    expect(toolFor({ ...base, abroad: null }, countryLocale('IN'))).toEqual({ ...base, abroad: null })
  })

  it('leaves out an India-only tool abroad and rewords one that has other words', () => {
    expect(toolFor({ ...base, abroad: null }, countryLocale('DE'))).toBeNull()
    const plain = { ...base }
    expect(toolFor(plain, countryLocale('DE'))).toBe(plain)
    const reworded = toolFor({ ...base, abroad: (loc, t) => ({ description: 'VAT words', inputSchema: describeProp(t.inputSchema, 'price', loc.currency) }) }, countryLocale('DE'))!
    expect(reworded.description).toBe('VAT words')
    expect(reworded.inputSchema.properties.price).toEqual({ type: 'number', description: 'EUR' })
    expect(base.inputSchema.properties.price.description).toBe('rupees')
  })
})

describe('storeRegion', () => {
  it("is India when the store's region cannot be read", async () => {
    region.getStoreRegion.mockResolvedValueOnce(undefined)
    expect(await storeRegion()).toEqual(INDIA_REGION)
    region.getStoreRegion.mockRejectedValueOnce(new Error('down'))
    expect(await storeRegion()).toEqual(INDIA_REGION)
  })
})

describe('withoutProp', () => {
  it('drops one property and its required entry, leaving the schema it came from', () => {
    const schema = { type: 'object' as const, properties: { a: { type: 'string' }, b: { type: 'number' } }, required: ['a', 'b'] }
    expect(withoutProp(schema, 'b')).toEqual({ type: 'object', properties: { a: { type: 'string' } }, required: ['a'] })
    expect(withoutProp({ type: 'object', properties: { a: {} } }, 'a')).toEqual({ type: 'object', properties: {} })
    expect(schema.properties).toHaveProperty('b')
  })
})
