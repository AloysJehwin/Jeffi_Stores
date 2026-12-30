import { describe, it, expect } from 'vitest'
import { entityTargets, normalizeSource, pickContentLocales, sourceHash } from '@/lib/i18n/content/source'

describe('normalizeSource / sourceHash', () => {
  it('trims and stringifies', () => {
    expect(normalizeSource('  Hammer ')).toBe('Hammer')
    expect(normalizeSource(null)).toBe('')
    expect(normalizeSource(undefined)).toBe('')
    expect(normalizeSource(12)).toBe('12')
  })

  it('hashes the trimmed text, so surrounding whitespace does not re-queue', () => {
    expect(sourceHash('Hammer')).toBe(sourceHash('  Hammer\n'))
    expect(sourceHash('Hammer')).not.toBe(sourceHash('Hammers'))
    expect(sourceHash('x')).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('pickContentLocales', () => {
  const store = { defaultLocale: 'en' as const, enabled: ['en', 'hi', 'ta'] as any }

  it('defaults the content language to the store default and targets the rest', () => {
    expect(pickContentLocales(null, store)).toEqual({ source: 'en', targets: ['hi', 'ta'] })
  })

  it('honours a stored content language', () => {
    expect(pickContentLocales('hi', store)).toEqual({ source: 'hi', targets: ['en', 'ta'] })
  })

  it('ignores a stored value that is not a language', () => {
    expect(pickContentLocales('xx', store)).toEqual({ source: 'en', targets: ['hi', 'ta'] })
  })
})

describe('entityTargets', () => {
  const locales = { source: 'en' as const, targets: ['hi', 'ta'] as any }

  it('targets the other languages for store content', () => {
    expect(entityTargets('product', locales)).toEqual(['hi', 'ta'])
  })

  it('also targets the content language for customer text, which can be in any language', () => {
    expect(entityTargets('review', locales)).toEqual(['en', 'hi', 'ta'])
  })

  it('targets nothing on a one-language store', () => {
    expect(entityTargets('review', { source: 'en', targets: [] })).toEqual([])
  })
})
