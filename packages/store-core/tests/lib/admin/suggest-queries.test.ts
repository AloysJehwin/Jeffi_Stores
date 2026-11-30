import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
}))

import { SUGGEST_HANDLERS, SUGGEST_TYPE_SCOPES, canSuggest } from '@/lib/admin/suggest-queries'

describe('suggest scope map', () => {
  it('covers exactly the handler types', () => {
    expect(Object.keys(SUGGEST_TYPE_SCOPES).sort()).toEqual(Object.keys(SUGGEST_HANDLERS).sort())
  })

  it('gives every type at least one scope', () => {
    for (const scopes of Object.values(SUGGEST_TYPE_SCOPES)) expect(scopes.length).toBeGreaterThan(0)
  })
})

describe('canSuggest', () => {
  it('allows a matching scope', () => {
    expect(canSuggest('super_admin', ['orders:read'], 'orders')).toBe(true)
  })

  it('treats write as read', () => {
    expect(canSuggest('super_admin', ['orders:write'], 'orders')).toBe(true)
  })

  it('allows any scope of a multi-scope type', () => {
    expect(canSuggest('super_admin', ['coupons:read'], 'customers')).toBe(true)
  })

  it('denies an unrelated scope', () => {
    expect(canSuggest('super_admin', ['products:read'], 'customers')).toBe(false)
    expect(canSuggest('super_admin', [], 'orders')).toBe(false)
  })

  it('denies unknown types, even for the platform administrator', () => {
    expect(canSuggest('administrator', [], 'nope')).toBe(false)
  })

  it('lets the platform administrator use every known type', () => {
    for (const t of Object.keys(SUGGEST_HANDLERS)) expect(canSuggest('administrator', [], t)).toBe(true)
  })
})
