import { describe, it, expect, vi, afterEach } from 'vitest'
import type { ReactElement } from 'react'
import * as intlServer from 'next-intl/server'

vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: async () => ({ defaultLocale: 'en', enabled: ['en', 'ta'] }) }))
const m = vi.hoisted(() => ({ country: 'IN' }))
vi.mock('@/lib/i18n/store-formatters', () => ({ getAppRegion: async () => ({ country: m.country }) }))

import IntlProvider from '@/components/i18n/IntlProvider'

// A server component: call it and read what it hands to the providers.
async function provided(namespaces?: string[]) {
  const element = (await IntlProvider({ children: 'x', namespaces })) as ReactElement<any>
  return { ...element.props, routing: element.props.children.props.value }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('IntlProvider', () => {
  it('sends the storefront its namespaces and the store’s languages', async () => {
    const { locale, messages, routing } = await provided()
    expect(locale).toBe('en')
    expect(messages.common.language).toBe('Language')
    expect(messages.storefront.chrome.cart.label).toBe('Cart')
    expect(routing).toEqual({ locale: 'en', defaultLocale: 'en', enabled: ['en', 'ta'], prefixed: true })
  })

  it('offers staff pages every language, without URL prefixes', async () => {
    vi.stubEnv('JEFFI_APP', 'admin')
    const { routing } = await provided(['common'])
    expect(routing.prefixed).toBe(false)
    expect(routing.enabled).toContain('gu')
    expect(routing.enabled).not.toContain('de')
    m.country = 'DE'
    expect((await provided(['common'])).routing.enabled).toContain('de')
  })

  it('hands the browser the request config’s time zone (the store’s in the store apps)', async () => {
    vi.spyOn(intlServer, 'getTimeZone').mockResolvedValueOnce('America/New_York')
    expect((await provided()).timeZone).toBe('America/New_York')
  })
})
