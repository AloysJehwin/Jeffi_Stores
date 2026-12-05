import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const save = vi.fn()
vi.mock('@admin/app/(admin)/admin/settings/_components/languages-actions', () => ({ saveStoreLanguages: (input: unknown) => save(input) }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: async () => ({ defaultLocale: 'en', enabled: ['en', 'ta'] }) }))

import { ToastProvider } from '@/contexts/ToastContext'
import StoreLanguagesClient from '@admin/app/(admin)/admin/settings/_components/StoreLanguagesClient'
import LanguagesPanel from '@admin/app/(admin)/admin/settings/_components/LanguagesPanel'

const box = (name: string) => screen.getByRole('checkbox', { name: new RegExp(name) }) as HTMLInputElement

describe('store languages', () => {
  beforeEach(() => {
    save.mockReset().mockResolvedValue({ ok: true, defaultLocale: 'en', enabled: ['en', 'hi'] })
  })
  afterEach(cleanup)

  it('starts from what the store offers and keeps the default ticked', async () => {
    render(await LanguagesPanel({ canWrite: true }))
    expect(box('Tamil').checked).toBe(true)
    expect(box('Hindi').checked).toBe(false)
    expect(box('English').checked).toBe(true)
    expect(box('English').disabled).toBe(true)
    expect(screen.getByText(/need approved templates/)).toBeInTheDocument()
  })

  it('saves the chosen languages', async () => {
    render(
      <ToastProvider>
        <StoreLanguagesClient defaultLocale="en" enabled={['en']} canWrite />
      </ToastProvider>,
    )
    fireEvent.click(box('Hindi'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith({ defaultLocale: 'en', enabled: ['en', 'hi'] }))
    expect(await screen.findByText('Languages saved')).toBeInTheDocument()
  })

  it('says when saving fails', async () => {
    save.mockRejectedValue(new Error('Insufficient permissions'))
    render(
      <ToastProvider>
        <StoreLanguagesClient defaultLocale="en" enabled={['en']} canWrite />
      </ToastProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Could not save the languages')).toBeInTheDocument()
  })

  it('offers no save without permission', () => {
    render(<StoreLanguagesClient defaultLocale="en" enabled={['en']} canWrite={false} />)
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.getByText(/needs permission to edit settings/)).toBeInTheDocument()
  })
})
