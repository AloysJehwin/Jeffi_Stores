import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ save: vi.fn(), own: vi.fn(), auth: null as null | { user: { id: string } | null } }))
vi.mock('@/lib/i18n/set-locale-action', () => ({ saveLocaleAction: m.save, ownLocaleAction: m.own }))
vi.mock('@/contexts/AuthContext', () => ({ useAuthOptional: () => m.auth }))

import PreferredLocaleSync from '@/components/i18n/PreferredLocaleSync'
import { LocaleRoutingProvider, type LocaleRoutingValue } from '@/components/i18n/LocaleRouting'

const STORE: LocaleRoutingValue = { locale: 'en', defaultLocale: 'en', enabled: ['en', 'ta', 'hi'], prefixed: true }
const show = (value: LocaleRoutingValue = STORE) =>
  render(
    <LocaleRoutingProvider value={value}>
      <PreferredLocaleSync />
    </LocaleRoutingProvider>,
  )

beforeEach(() => {
  m.save.mockResolvedValue({ saved: true })
  m.own.mockResolvedValue(null)
  m.auth = { user: { id: 'u1' } }
  sessionStorage.clear()
  document.cookie = 'jeffi_locale=; Max-Age=0; Path=/'
})

describe('PreferredLocaleSync', () => {
  it('brings the saved language to a new device', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    m.own.mockResolvedValue('ta')
    show()
    await waitFor(() => expect(assign).toHaveBeenCalled())
    expect(document.cookie).toContain('jeffi_locale=ta')
    expect(new URL(String(assign.mock.calls[0][0])).pathname.startsWith('/ta')).toBe(true)
  })

  it('keeps a language picked before signing in when none is saved', async () => {
    document.cookie = 'jeffi_locale=hi; Path=/'
    show({ ...STORE, locale: 'hi' })
    await waitFor(() => expect(m.save).toHaveBeenCalledWith('hi'))
  })

  it('keeps the language of the page for an account with none saved and none picked', async () => {
    show({ ...STORE, locale: 'hi' })
    await waitFor(() => expect(m.save).toHaveBeenCalledWith('hi'))
    expect(document.cookie).toContain('jeffi_locale=hi')
  })

  it('saves nothing on the pages in the first language of the store', async () => {
    show()
    await waitFor(() => expect(m.own).toHaveBeenCalled())
    await Promise.resolve()
    expect(m.save).not.toHaveBeenCalled()
    expect(document.cookie).not.toContain('jeffi_locale=')
  })

  it('runs once per tab for the same account', async () => {
    show()
    await waitFor(() => expect(m.own).toHaveBeenCalledTimes(1))
    show()
    await Promise.resolve()
    expect(m.own).toHaveBeenCalledTimes(1)
  })

  it('does nothing signed out, off the storefront or with one language', async () => {
    m.auth = { user: null }
    show()
    m.auth = { user: { id: 'u2' } }
    show({ ...STORE, prefixed: false })
    show({ ...STORE, enabled: ['en'] })
    await Promise.resolve()
    expect(m.own).not.toHaveBeenCalled()
  })
})
