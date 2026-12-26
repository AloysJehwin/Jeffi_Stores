import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ cookie: undefined as string | undefined, active: true, translate: vi.fn() }))
vi.mock('react', async importOriginal => ({ ...(await importOriginal<typeof import('react')>()), cache: (fn: unknown) => fn }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (m.cookie ? { value: m.cookie } : undefined) }) }))
vi.mock('@/lib/showcase/multilingual', () => ({ showcaseMultilingualActive: async () => m.active, translateShowcase: m.translate }))

import { multilingualFor } from '@showcase/lib/multilingual'

const site = { id: 's1', business: { language: 'ta' } } as never

describe('the language of a Showcase page', () => {
  beforeEach(() => {
    m.translate.mockReset().mockResolvedValue({ page: 1 })
    m.cookie = undefined
  })

  it('is the one the visitor chose in the footer', async () => {
    m.cookie = 'hi'
    expect(await multilingualFor(site)).toEqual({ active: true, locale: 'hi', translated: { page: 1 } })
  })

  it('stays the site’s own for a language the footer does not list', async () => {
    for (const code of ['fr', 'ar', 'xx']) {
      m.cookie = code
      expect(await multilingualFor(site)).toEqual({ active: true, locale: 'ta', translated: null })
    }
    expect(m.translate).not.toHaveBeenCalled()
  })
})
