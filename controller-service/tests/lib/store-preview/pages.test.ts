import { describe, expect, it } from 'vitest'
import { previewPageOf } from '@controller/lib/store-preview/pages'

const at = (path: string, query = '') => previewPageOf(path, new URLSearchParams(query))

describe('previewPageOf', () => {
  it('knows the pages a preview has, in every spelling the designs link to', () => {
    for (const p of ['', '/']) expect(at(p)).toEqual({ page: 'home' })
    for (const p of ['/products', '/products/', '/shop', '/search', '/collections', '/collections/new-in']) expect(at(p)).toEqual({ page: 'products' })
    for (const p of ['/categories/story-books', '/category/story-books/', '/products?category=story-books']) {
      const [path, query] = p.split('?')
      expect(at(path, query), p).toEqual({ page: 'category', slug: 'story-books' })
    }
    expect(at('/categories')).toEqual({ page: 'categories' })
    expect(at('/products/leather-journal')).toEqual({ page: 'product', slug: 'leather-journal' })
    expect(at('/product/caf%C3%A9-cup')).toEqual({ page: 'product', slug: 'café-cup' })
    expect([at('/about')?.page, at('/contact')?.page]).toEqual(['about', 'contact'])
  })

  it('reads what was searched for', () => {
    expect(at('/products', 'search=%20red%20pen%20')).toEqual({ page: 'products', search: 'red pen' })
    expect(at('/search', 'q=pen')).toEqual({ page: 'products', search: 'pen' })
    expect(at('/search', `q=${'x'.repeat(200)}`)?.search).toHaveLength(80)
  })

  it('has no cart, checkout, account or policies: those come with the real store', () => {
    for (const p of ['/cart', '/checkout', '/account/orders', '/login', '/wishlist', '/compare', '/shipping-policy', '/returns', '/support', '/products/a/b', '/%E0%A4%A']) expect(at(p), p).toBeNull()
  })
})
