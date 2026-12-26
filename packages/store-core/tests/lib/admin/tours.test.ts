import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { TOURS, tourForPath, visibleSteps, normalizeTourPath, autoStartApplies, shouldAutoStart, NEW_ADMIN_DAYS, NEW_STORE_DAYS } from '@/lib/admin/tours'

const en = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../i18n/messages/en/admin.tours.json'), 'utf8'))
const at = (key: string) => key.split('.').reduce<any>((n, k) => n?.[k], en)

describe('tourForPath', () => {
  it('matches exact paths and ignores query strings and trailing slashes', () => {
    expect(tourForPath('/admin/orders')?.id).toBe('orders')
    expect(tourForPath('/admin/orders/')?.id).toBe('orders')
    expect(tourForPath('/admin/orders?tab=list')?.id).toBe('orders')
  })
  it('accepts admin-host paths without the /admin prefix', () => {
    expect(normalizeTourPath('/dashboard')).toBe('/admin/dashboard')
    expect(tourForPath('/dashboard')?.id).toBe('dashboard')
  })
  it('matches regex tours on detail pages only', () => {
    expect(tourForPath('/admin/products/add')?.id).toBe('productForm')
    expect(tourForPath('/admin/products/abc-123/edit')?.id).toBe('productForm')
    expect(tourForPath('/admin/products')?.id).toBe('products')
    expect(tourForPath('/admin/products/abc-123')).toBeNull()
  })
  it('returns null where there is no tour', () => {
    expect(tourForPath('/admin/nothing-here')).toBeNull()
  })
})

describe('visibleSteps', () => {
  const steps = [
    { title: 'a', body: 'a' },
    { target: 'x.one', title: 'b', body: 'b' },
    { target: 'x.two', title: 'c', body: 'c', mobile: false },
    { target: 'x.gone', title: 'd', body: 'd' },
  ]
  it('keeps the intro and the steps whose target is present, drops missing ones', () => {
    expect(visibleSteps(steps, new Set(['x.one', 'x.two']), false).map(s => s.title)).toEqual(['a', 'b', 'c'])
  })
  it('drops mobile:false steps on phones', () => {
    expect(visibleSteps(steps, ['x.one', 'x.two'], true).map(s => s.title)).toEqual(['a', 'b'])
  })
  it('drops indiaOnly steps abroad', () => {
    const own = [...steps, { target: 'x.one', title: 'e', body: 'e', indiaOnly: true as const }]
    expect(visibleSteps(own, ['x.one', 'x.two'], false).map(s => s.title)).toEqual(['a', 'b', 'c', 'e'])
    expect(visibleSteps(own, ['x.one', 'x.two'], false, false).map(s => s.title)).toEqual(['a', 'b', 'c'])
  })
})

describe('auto-start rule', () => {
  const now = new Date('2026-12-17T00:00:00Z')
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000)
  const base = { enabled: true, now, storeFirstAdminAt: daysAgo(400), adminCreatedAt: daysAgo(400) }

  it('is off when the Site controls switch is off', () => {
    expect(autoStartApplies({ ...base, enabled: false, adminCreatedAt: daysAgo(1) })).toBe(false)
  })
  it('never interrupts an old store with an old admin', () => {
    expect(autoStartApplies(base)).toBe(false)
  })
  it('applies to a new store', () => {
    expect(autoStartApplies({ ...base, storeFirstAdminAt: daysAgo(NEW_STORE_DAYS - 1) })).toBe(true)
    expect(autoStartApplies({ ...base, storeFirstAdminAt: daysAgo(NEW_STORE_DAYS + 1) })).toBe(false)
  })
  it('applies to a new admin in an old store', () => {
    expect(autoStartApplies({ ...base, adminCreatedAt: daysAgo(NEW_ADMIN_DAYS - 1) })).toBe(true)
    expect(autoStartApplies({ ...base, adminCreatedAt: daysAgo(NEW_ADMIN_DAYS + 1) })).toBe(false)
  })
  it('treats missing dates as old', () => {
    expect(autoStartApplies({ ...base, storeFirstAdminAt: null, adminCreatedAt: undefined })).toBe(false)
  })

  const tour = { id: 'orders', version: 2 }
  it('starts a tour that is new to the admin', () => {
    expect(shouldAutoStart(tour, {}, true)).toBe(true)
  })
  it('does not start when auto-start does not apply', () => {
    expect(shouldAutoStart(tour, {}, false)).toBe(false)
  })
  it('skips a tour finished or dismissed at its current version, but not an older one', () => {
    expect(shouldAutoStart(tour, { orders: { version: 2, status: 'completed' } }, true)).toBe(false)
    expect(shouldAutoStart(tour, { orders: { version: 2, status: 'dismissed' } }, true)).toBe(false)
    expect(shouldAutoStart(tour, { orders: { version: 1, status: 'completed' } }, true)).toBe(true)
  })
  it("stops everything after a '*' dismissal", () => {
    expect(shouldAutoStart(tour, { '*': { version: 1, status: 'dismissed' } }, true)).toBe(false)
  })
})

describe('registry', () => {
  it('has unique ids that fit the column', () => {
    const ids = TOURS.map(t => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id.length).toBeLessThanOrEqual(64)
  })
  it.each(TOURS.map(t => [t.id, t] as const))('%s: 3-6 steps, centred intro first, copy exists in English', (_id, tour) => {
    expect(tour.steps.length).toBeGreaterThanOrEqual(3)
    expect(tour.steps.length).toBeLessThanOrEqual(6)
    expect(tour.steps[0].target).toBeUndefined()
    expect(tour.version).toBeGreaterThanOrEqual(1)
    for (const s of tour.steps) {
      expect(typeof at(s.title)).toBe('string')
      expect(typeof at(s.body)).toBe('string')
    }
  })
})
