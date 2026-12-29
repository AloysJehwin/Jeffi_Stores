import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ cookie: undefined as string | undefined, active: true, translate: vi.fn(), site: null as unknown }))
vi.mock('react', async importOriginal => ({ ...(await importOriginal<typeof import('react')>()), cache: (fn: unknown) => fn }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (m.cookie ? { value: m.cookie } : undefined) }) }))
vi.mock('@/lib/showcase/multilingual', () => ({ showcaseMultilingualActive: async () => m.active, translateShowcase: m.translate }))
vi.mock('@showcase/lib/site', () => ({ currentSite: async () => m.site }))

import { multilingualFor, pageLocale } from '@showcase/lib/multilingual'

const site = { id: 's1', business: { language: 'ta' } } as never

describe('the language of a Showcase page', () => {
  beforeEach(() => {
    m.translate.mockReset().mockResolvedValue({ page: 1 })
    m.cookie = undefined
    m.active = true
    m.site = null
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

  // The page's labels (form, notes) speak it too, whatever the visitor's browser does: one language on a page.
  it('is the site’s own for the whole page, a draft too, and English when it names none', async () => {
    m.active = false
    m.site = { ...(site as object), status: 'live' }
    expect(await pageLocale()).toBe('ta')
    m.site = { id: 's2', status: 'draft', business: {} }
    expect(await pageLocale()).toBe('en')
  })

  it('is the one chosen with the add-on, and none off a site', async () => {
    m.cookie = 'hi'
    m.site = { ...(site as object), status: 'live' }
    expect(await pageLocale()).toBe('hi')
    m.site = null
    expect(await pageLocale()).toBeNull()
  })
})
