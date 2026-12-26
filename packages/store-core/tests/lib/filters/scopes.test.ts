import { describe, it, expect } from 'vitest'
import { mayRead, readScopes } from '@/lib/filters/scopes'

const orders = { scope: 'orders:read', exportScope: 'orders:export' }
const amazon = { scope: 'amazon:read', alsoScopes: ['products:read'] }

describe('the scopes a list takes', () => {
  it('is its own scope, and its export scope for an export', () => {
    expect(readScopes(orders)).toBe('orders:read')
    expect(readScopes(orders, true)).toBe('orders:export')
    expect(readScopes(amazon)).toEqual(['amazon:read', 'products:read'])
    expect(readScopes(amazon, true)).toEqual(['amazon:read', 'products:read'])
  })

  it('needs every one of them', () => {
    const who = (...scopes: string[]) => ({ role: 'admin', scopes })
    expect(mayRead(who('amazon:read'), amazon)).toBe(false)
    expect(mayRead(who('amazon:read', 'products:read'), amazon)).toBe(true)
  })
})
