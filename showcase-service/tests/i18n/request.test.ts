// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The Showcase app's request config: the page's language on a site's host, the visitor's own elsewhere.

const m = vi.hoisted(() => ({ page: null as string | null, visitor: vi.fn(), load: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('next-intl/server', () => ({ getRequestConfig: (fn: unknown) => fn }))
vi.mock('@showcase/lib/multilingual', () => ({ pageLocale: async () => m.page }))
vi.mock('@/lib/i18n/resolve-locale', () => ({ resolveRequestLocale: m.visitor }))
vi.mock('@/lib/i18n/store-formatters', () => ({ getAppRegion: async () => ({ timeZone: 'UTC' }) }))
vi.mock('@jeffi/i18n/load', () => ({ loadMessages: m.load }))

import config from '@showcase/i18n/request'

const run = () => (config as unknown as (p: unknown) => Promise<{ locale: string; messages: unknown }>)({ requestLocale: Promise.resolve(undefined) })

beforeEach(() => {
  m.visitor.mockReset().mockResolvedValue('de')
  m.load.mockReset().mockImplementation(async (locale: string) => ({ locale }))
})

describe('the Showcase request config', () => {
  it('speaks the page’s language on a site, not the visitor’s', async () => {
    m.page = 'ta'
    expect(await run()).toMatchObject({ locale: 'ta', messages: { locale: 'ta' } })
    expect(m.visitor).not.toHaveBeenCalled()
  })

  it('speaks the visitor’s own off a site', async () => {
    m.page = null
    expect(await run()).toMatchObject({ locale: 'de', messages: { locale: 'de' } })
  })
})
