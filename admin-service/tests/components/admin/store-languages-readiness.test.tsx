import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { LOCALE_INFO, type Locale, type LocaleStatus } from '@jeffi/i18n'

const save = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ label, value, options, onChange }: { label?: string; value?: string; options: { value: string; label: string; hint?: string }[]; onChange?: (v: string) => void }) => (
    <select aria-label={label} value={value} onChange={e => onChange?.(e.target.value)}>
      {options.map(o => <option key={o.value} value={o.value}>{[o.label, o.hint].filter(Boolean).join(' ')}</option>)}
    </select>
  ),
}))
vi.mock('@admin/app/(admin)/admin/settings/_components/languages-actions', () => ({
  saveStoreLanguages: (input: unknown) => save(input),
  saveContentLocale: async () => ({ ok: true }),
}))

import { ToastProvider } from '@/contexts/ToastContext'
import StoreLanguagesClient from '@admin/app/(admin)/admin/settings/_components/StoreLanguagesClient'

// One language's readiness for the length of a check: the card reads it from the one table.
async function withStatus(code: Locale, status: LocaleStatus, check: () => void | Promise<void>) {
  const info = LOCALE_INFO[code] as { status: LocaleStatus }
  const was = info.status
  info.status = status
  try {
    await check()
  } finally {
    info.status = was
  }
}

const show = (enabled: Locale[] = ['en']) =>
  render(
    <ToastProvider>
      <StoreLanguagesClient defaultLocale="en" enabled={enabled} canWrite />
    </ToastProvider>,
  )
const box = (name: string) => screen.queryByRole('checkbox', { name: new RegExp(name) })
const defaultChoices = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLOptionElement>('select option'), o => o.value)

beforeEach(() => {
  save.mockReset().mockResolvedValue({ ok: true, defaultLocale: 'en', enabled: ['en'] })
})
afterEach(cleanup)

describe('store languages and readiness', () => {
  it('shows no beta label while every language is live', () => {
    show()
    expect(screen.queryByText('Beta')).toBeNull()
    expect(screen.queryByText(/still being translated/)).toBeNull()
  })

  it('never offers a hidden language, and saving drops one the store still lists', async () => {
    await withStatus('ta', 'hidden', async () => {
      const { container } = show(['en', 'ta'])
      expect(box('Tamil')).toBeNull()
      expect(box('Hindi')).not.toBeNull()
      expect(defaultChoices(container)).not.toContain('ta')
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(save).toHaveBeenCalledWith({ defaultLocale: 'en', enabled: ['en'] }))
    })
  })

  it('lets the owner enable a beta language, labelled as such', async () => {
    await withStatus('ta', 'beta', () => {
      const { container } = show()
      expect(box('Tamil')?.closest('label')?.textContent).toContain('Beta')
      expect(container.querySelector('select option[value="ta"]')?.textContent).toContain('Beta')
      expect(screen.getByText(/still being translated/)).toBeTruthy()
    })
  })
})
