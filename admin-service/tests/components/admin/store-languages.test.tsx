import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const save = vi.fn()
const saveContent = vi.fn()
const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ label, value, options, onChange, disabled }: { label?: string; value?: string; options: { value: string; label: string }[]; onChange?: (v: string) => void; disabled?: boolean }) => (
    <select aria-label={label} value={value} disabled={disabled} onChange={e => onChange?.(e.target.value)}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))
vi.mock('@admin/app/(admin)/admin/settings/_components/languages-actions', () => ({
  saveStoreLanguages: (input: unknown) => save(input),
  saveContentLocale: (input: unknown) => saveContent(input),
}))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: async () => ({ defaultLocale: 'en', enabled: ['en', 'ta'] }) }))
vi.mock('@/lib/i18n/content/settings', () => ({ getContentLocaleSetting: async () => 'ta' }))
vi.mock('@/components/admin/translations/ContentBackfill', () => ({ default: () => <div data-testid="backfill" /> }))
vi.mock('@admin/app/(admin)/admin/settings/_components/TranslationStatusCard', () => ({ default: () => <div data-testid="status" /> }))

import { ToastProvider } from '@/contexts/ToastContext'
import StoreLanguagesClient from '@admin/app/(admin)/admin/settings/_components/StoreLanguagesClient'
import LanguagesPanel from '@admin/app/(admin)/admin/settings/_components/LanguagesPanel'
import ContentLanguageCard from '@admin/app/(admin)/admin/settings/_components/ContentLanguageCard'

const box = (name: string) => screen.getByRole('checkbox', { name: new RegExp(name) }) as HTMLInputElement

describe('store languages', () => {
  beforeEach(() => {
    save.mockReset().mockResolvedValue({ ok: true, defaultLocale: 'en', enabled: ['en', 'hi'] })
    saveContent.mockReset().mockResolvedValue({ ok: true, contentLocale: 'ta' })
    refresh.mockReset()
  })
  afterEach(cleanup)

  it('starts from what the store offers and keeps the default ticked', async () => {
    render(await LanguagesPanel({ canWrite: true, canTranslate: false }))
    expect(box('Tamil').checked).toBe(true)
    expect(box('Hindi').checked).toBe(false)
    expect(box('English').checked).toBe(true)
    expect(box('English').disabled).toBe(true)
    expect(screen.getByText(/need approved templates/)).toBeTruthy()
    expect(screen.queryByTestId('backfill')).toBeNull()
    expect(screen.queryByTestId('status')).toBeNull()
  })

  it('shows the content language and, with translation access, the status and the backfill', async () => {
    render(await LanguagesPanel({ canWrite: true, canTranslate: true }))
    expect(screen.getByText('Content language')).toBeTruthy()
    expect(screen.getByText('Writing in Tamil')).toBeTruthy()
    expect(screen.getByTestId('status')).toBeTruthy()
    expect(screen.getByTestId('backfill')).toBeTruthy()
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
    expect(await screen.findByText('Languages saved')).toBeTruthy()
    expect(refresh).toHaveBeenCalled()
  })

  it('says when saving fails', async () => {
    save.mockRejectedValue(new Error('Insufficient permissions'))
    render(
      <ToastProvider>
        <StoreLanguagesClient defaultLocale="en" enabled={['en']} canWrite />
      </ToastProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Could not save the languages')).toBeTruthy()
  })

  it('offers no save without permission', () => {
    render(<StoreLanguagesClient defaultLocale="en" enabled={['en']} canWrite={false} />)
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.getByText(/needs permission to edit settings/)).toBeTruthy()
  })
})

describe('content language', () => {
  beforeEach(() => {
    saveContent.mockReset().mockResolvedValue({ ok: true, contentLocale: 'ta' })
  })
  afterEach(cleanup)

  const card = (props: Partial<React.ComponentProps<typeof ContentLanguageCard>> = {}) => (
    <ToastProvider>
      <ContentLanguageCard defaultLocale="en" enabled={['en', 'ta']} contentLocale={null} canWrite {...props} />
    </ToastProvider>
  )

  it('follows the default language until another is chosen, and saves the choice', async () => {
    render(card())
    expect(screen.getByText('Writing in English')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true)
    fireEvent.change(screen.getByLabelText('Language you write in'), { target: { value: 'ta' } })
    expect(screen.getByText(/does not translate or rewrite anything/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveContent).toHaveBeenCalledWith({ contentLocale: 'ta' }))
    expect(await screen.findByText('Content language saved')).toBeTruthy()
  })

  it('says when saving fails', async () => {
    saveContent.mockResolvedValue({ ok: false })
    render(card())
    fireEvent.change(screen.getByLabelText('Language you write in'), { target: { value: 'ta' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Could not save the content language')).toBeTruthy()
  })

  it('needs a second language, and permission to change', () => {
    render(card({ enabled: ['en'] }))
    expect(screen.getByLabelText('Language you write in')).toHaveProperty('disabled', true)
    expect(screen.getByText(/Offer a second language/)).toBeTruthy()
    cleanup()
    render(card({ canWrite: false }))
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })
})
