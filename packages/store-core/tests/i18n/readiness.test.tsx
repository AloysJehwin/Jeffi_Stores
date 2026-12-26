import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { LOCALE_INFO, type Locale, type LocaleStatus } from '@jeffi/i18n'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ getCurrentTenant: () => null }))
vi.mock('@/lib/i18n/set-locale-action', () => ({ saveLocaleAction: vi.fn(), ownLocaleAction: vi.fn() }))

import PreferredLanguageField from '@/components/i18n/PreferredLanguageField'
import { LocaleRoutingProvider, type LocaleRoutingValue } from '@/components/i18n/LocaleRouting'
import { parseStoreLocales } from '@/lib/i18n/store-locales'

// One language's readiness for the length of a check: every list reads it from the one table.
function withStatus(code: Locale, status: LocaleStatus, check: () => void) {
  const info = LOCALE_INFO[code] as { status: LocaleStatus }
  const was = info.status
  info.status = status
  try {
    check()
  } finally {
    info.status = was
  }
}

const STORE: LocaleRoutingValue = { locale: 'en', defaultLocale: 'en', enabled: ['en', 'ta', 'hi'], prefixed: true }

// What the preferred-language field lists once opened.
function listed(value: LocaleRoutingValue): string[] {
  render(
    <LocaleRoutingProvider value={value}>
      <PreferredLanguageField />
    </LocaleRoutingProvider>,
  )
  fireEvent.click(screen.getByRole('combobox'))
  const names = screen.getAllByRole('option').map(o => o.textContent ?? '')
  cleanup()
  return names
}

afterEach(cleanup)

describe('store languages and readiness', () => {
  it('drop a hidden language, a hidden default falling back to English', () => {
    withStatus('ta', 'hidden', () => {
      expect(parseStoreLocales('en', 'en,ta,hi')).toEqual({ defaultLocale: 'en', enabled: ['en', 'hi'] })
      expect(parseStoreLocales('ta', 'ta,hi')).toEqual({ defaultLocale: 'en', enabled: ['en', 'hi'] })
    })
  })

  it('keep a beta language the owner chose', () => {
    withStatus('ta', 'beta', () => {
      expect(parseStoreLocales('ta', 'hi')).toEqual({ defaultLocale: 'ta', enabled: ['hi', 'ta'] })
    })
  })
})

describe('PreferredLanguageField and readiness', () => {
  it('lists every live language on offer', () => {
    expect(listed(STORE)).toHaveLength(3)
  })

  it('never lists a hidden language', () => {
    withStatus('ta', 'hidden', () => {
      const names = listed(STORE)
      expect(names).toHaveLength(2)
      expect(names.join(' ')).not.toContain('Tamil')
    })
  })

  it('lists a beta language where the app offers it, and only there', () => {
    withStatus('ta', 'beta', () => {
      expect(listed(STORE).join(' ')).toContain('Tamil')
      expect(listed({ ...STORE, prefixed: false }).join(' ')).toContain('Tamil')
      expect(listed({ ...STORE, enabled: ['en', 'hi'], prefixed: false }).join(' ')).not.toContain('Tamil')
    })
  })
})
