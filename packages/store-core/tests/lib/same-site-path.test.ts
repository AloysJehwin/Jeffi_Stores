import { describe, it, expect } from 'vitest'
import { sameSitePath } from '@/lib/shared/same-site-path'

describe('sameSitePath', () => {
  it.each([
    '/cart',
    '/ta/products/kettle?size=1#reviews',
    '/checkout?from=https://a.example//b',
    '/api/vault/handoff?target=%2Flibrary&state=abc',
  ])('keeps %s', path => {
    expect(sameSitePath(path)).toBe(path)
  })

  it.each([
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    '/\n/evil.example',
    '/.//evil.example',
    // Another site once the portal prefix or the language is taken off.
    '/business//evil.example',
    '/ta//evil.example',
    'javascript:alert(1)',
    'cart',
    '',
    null,
    undefined,
  ])('refuses %j', raw => {
    expect(sameSitePath(raw)).toBeNull()
  })
})
