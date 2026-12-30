import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ save: vi.fn() }))
vi.mock('@/lib/i18n/set-locale-action', () => ({ saveLocaleAction: m.save }))

import LanguageSwitcher, { rememberLocale } from '@/components/i18n/LanguageSwitcher'
import { LocaleRoutingProvider, type LocaleRoutingValue } from '@/components/i18n/LocaleRouting'

const STORE: LocaleRoutingValue = { locale: 'en', defaultLocale: 'en', enabled: ['en', 'ta'], prefixed: true }
const show = (value: LocaleRoutingValue) =>
  render(
    <LocaleRoutingProvider value={value}>
      <LanguageSwitcher showLabel />
    </LocaleRoutingProvider>,
  )
const pick = async (name: RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Language' }))
  await waitFor(() => screen.getByRole('listbox'))
  fireEvent.click(screen.getByRole('option', { name }))
}

beforeEach(() => {
  m.save.mockResolvedValue({ saved: true })
  document.cookie = 'jeffi_locale=; Max-Age=0; Path=/'
})

describe('LanguageSwitcher', () => {
  it('is not there when only one language is offered', () => {
    const { container } = show({ ...STORE, enabled: ['en'] })
    expect(container).toBeEmptyDOMElement()
  })

  it('names each language in its own script, with its English name under it', async () => {
    show(STORE)
    expect(screen.getByText('Language')).toBeInTheDocument()
    const box = screen.getByRole('combobox', { name: 'Language' })
    expect(box).toHaveTextContent('English')
    fireEvent.click(box)
    await waitFor(() => screen.getByRole('listbox'))
    expect(screen.getByText('தமிழ்')).toHaveAttribute('lang', 'ta')
    expect(screen.getByRole('option', { name: /தமிழ்/ })).toHaveTextContent('Tamil')
  })

  it('remembers the choice and goes to the prefixed address', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    show(STORE)
    await pick(/தமிழ்/)
    await waitFor(() => expect(assign).toHaveBeenCalled())
    expect(m.save).toHaveBeenCalledWith('ta')
    expect(document.cookie).toContain('jeffi_locale=ta')
    const target = new URL(String(assign.mock.calls[0][0]))
    expect(target.origin).toBe(window.location.origin)
    expect(target.pathname.startsWith('/ta')).toBe(true)
  })

  it('reloads where URLs carry no language, even if saving fails', async () => {
    m.save.mockRejectedValue(new Error('offline'))
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    show({ ...STORE, prefixed: false })
    await pick(/தமிழ்/)
    await waitFor(() => expect(reload).toHaveBeenCalled())
  })

  it('writes the language cookie', () => {
    rememberLocale('hi')
    expect(document.cookie).toContain('jeffi_locale=hi')
  })
})
