import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', async importOriginal => ({ ...(await importOriginal<object>()), useActionToast: () => toast }))

import TranslatePrompt from '@/components/admin/translations/TranslatePrompt'
import { TRANSLATIONS_CHANGED } from '@/components/admin/translations/run'
import { PROMPT_COOKIE } from '@/lib/i18n/content/prompt'

const panel = (rows: unknown[] = []) => ({
  entity: 'product',
  id: 'p1',
  locales: { source: 'en', targets: ['hi', 'ta'] },
  fields: [
    { field: 'name', policy: 'translate', kind: 'short', source: 'Steel bottle' },
    { field: 'description', policy: 'translate', kind: 'html', source: '<p>Cold</p>' },
  ],
  rows,
  ai: true,
  price: { name: 0.2, description: 0.5 },
  related: [],
})
const ok = (data: unknown) => ({ ok: true, json: async () => data })
const leaveNote = () => {
  document.cookie = `${PROMPT_COOKIE}=${encodeURIComponent(JSON.stringify([{ entity: 'product', id: 'p1', fields: ['name'] }]))}; path=/`
}

describe('TranslatePrompt', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  const posts = () => fetchMock.mock.calls.filter(c => c[1]?.method === 'POST').map(c => JSON.parse(c[1].body))

  beforeEach(() => {
    fetchMock = vi.fn<(...a: any[]) => any>().mockImplementation(async (_url: string, init?: RequestInit) =>
      ok(init?.method === 'POST' ? { translated: 2, failed: 0, remaining: 0, chargedInr: 0, stoppedBy: 'empty' } : panel())
    )
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    document.cookie = `${PROMPT_COOKIE}=; path=/; max-age=0`
  })

  it('stays out of the way without a note from a save', () => {
    render(<TranslatePrompt />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lists what changed with both prices, and translates it free when asked', async () => {
    leaveNote()
    const changed = vi.fn()
    window.addEventListener(TRANSLATIONS_CHANGED, changed)
    render(<TranslatePrompt />)
    expect(await screen.findByText('Translate what you changed?')).toBeInTheDocument()
    expect(screen.getByText('Products')).toBeInTheDocument()
    expect(screen.getByText('Name')).toBeInTheDocument()
    expect(screen.getByText(/Into Hindi, Tamil/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI translate (about ₹0.4)' })).toBeInTheDocument()
    expect(document.cookie).not.toContain(PROMPT_COOKIE)
    expect(posts()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Translate (free)' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(posts()).toEqual([{ entity: 'product', id: 'p1', engine: 'free', fields: ['name'] }])
    expect(toast.success).toHaveBeenCalledWith('Translated 2 texts.')
    expect(changed).toHaveBeenCalled()
    window.removeEventListener(TRANSLATIONS_CHANGED, changed)
  })

  it('translates nothing on Not now', async () => {
    leaveNote()
    render(<TranslatePrompt />)
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(posts()).toEqual([])
  })

  it('does not ask when the saved text is already translated', async () => {
    const done = (locale: string) => ({ field: 'name', locale, text: 'x', status: 'ready', origin: 'machine', engine: 'free', sourceChanged: false, wrongScript: false })
    fetchMock.mockResolvedValue(ok(panel([done('hi'), done('ta')])))
    leaveNote()
    render(<TranslatePrompt />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
