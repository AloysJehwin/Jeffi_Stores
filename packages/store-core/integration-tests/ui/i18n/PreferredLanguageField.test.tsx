import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ save: vi.fn() }))
vi.mock('@/lib/i18n/set-locale-action', () => ({ saveLocaleAction: m.save, ownLocaleAction: vi.fn() }))

import PreferredLanguageField from '@/components/i18n/PreferredLanguageField'
import { LocaleRoutingProvider, type LocaleRoutingValue } from '@/components/i18n/LocaleRouting'

const STORE: LocaleRoutingValue = { locale: 'en', defaultLocale: 'en', enabled: ['en', 'ta', 'hi'], prefixed: true }
const show = (value: LocaleRoutingValue, hint?: string) =>
  render(
    <LocaleRoutingProvider value={value}>
      <PreferredLanguageField hint={hint} />
    </LocaleRoutingProvider>,
  )

beforeEach(() => {
  m.save.mockResolvedValue({ saved: true })
  document.cookie = 'jeffi_locale=; Max-Age=0; Path=/'
})

describe('PreferredLanguageField', () => {
  it('offers the languages on offer, each in its own script with the English name', () => {
    show(STORE)
    expect(screen.getByText('Preferred language')).toBeInTheDocument()
    expect(screen.getByText('Pages, emails and messages follow the language you choose.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('combobox'))
    expect(screen.getByRole('option', { name: /தமிழ்/ })).toHaveTextContent('Tamil')
    expect(screen.getByRole('option', { name: /हिन्दी/ })).toHaveTextContent('Hindi')
    expect(screen.getAllByRole('option')).toHaveLength(3)
  })

  it('saves the choice and loads the page at its prefixed address', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    show(STORE)
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: /தமிழ்/ }))
    await waitFor(() => expect(assign).toHaveBeenCalled())
    expect(m.save).toHaveBeenCalledWith('ta')
    expect(document.cookie).toContain('jeffi_locale=ta')
    expect(new URL(String(assign.mock.calls[0][0])).pathname.startsWith('/ta')).toBe(true)
  })

  it('reloads where URLs carry no language', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    show({ ...STORE, prefixed: false })
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: /हिन्दी/ }))
    await waitFor(() => expect(reload).toHaveBeenCalled())
    expect(m.save).toHaveBeenCalledWith('hi')
  })

  it('does nothing when the current language is picked again', () => {
    show(STORE)
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(screen.getByRole('option', { name: /English/ }))
    expect(m.save).not.toHaveBeenCalled()
  })

  it('is read only, and says so, when the store offers one language', () => {
    show({ ...STORE, enabled: ['en'] })
    expect(screen.getByRole('combobox')).toBeDisabled()
    expect(screen.getByText('This store is available in English only.')).toBeInTheDocument()
  })

  it('takes a hint from the screen it sits on', () => {
    show({ ...STORE, prefixed: false }, 'The admin panel follows this language.')
    expect(screen.getByText('The admin panel follows this language.')).toBeInTheDocument()
  })
})
