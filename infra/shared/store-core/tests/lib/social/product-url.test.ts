import { afterEach, describe, expect, it, vi } from 'vitest'
import { categoryUrl, productUrl } from '@/lib/social/product-url'

afterEach(() => vi.unstubAllGlobals())

const at = (hostname: string) => vi.stubGlobal('window', { location: { hostname } })

describe('links from the admin to a page of the shop', () => {
  it("go to the shop's own address, not the admin's", () => {
    at('admin-teststore.jeffistores.in')
    expect(productUrl('laptop-stand')).toBe('https://teststore.jeffistores.in/products/laptop-stand')
    expect(categoryUrl('electronics')).toBe('https://teststore.jeffistores.in/categories/electronics')
    at('admin.jeffistores.in')
    expect(categoryUrl('electronics')).toBe('https://jeffistores.in/categories/electronics')
  })

  it('take the address they are given, always with a scheme', () => {
    expect(categoryUrl('tools', 'shop.example.com/')).toBe('https://shop.example.com/categories/tools')
    expect(productUrl('hammer', 'http://localhost:3000')).toBe('http://localhost:3000/products/hammer')
  })
})
