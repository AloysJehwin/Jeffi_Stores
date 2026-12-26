import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/admin/marketing/messaging/new',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn(), showConfirm: vi.fn() }), useToastOptional: () => null }))
const confirm = vi.fn<(...a: any[]) => Promise<boolean>>()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/components/admin/MobileEditBlock', () => ({ default: ({ children }: any) => <>{children}</> }))
vi.mock('@/hooks/useStoreFlags', async orig => ({ ...(await orig<any>()), useMessagingChannels: () => ({ sms: true, whatsapp: true, push: true }) }))
vi.mock('@/hooks/useDraftLock', async orig => ({
  ...(await orig<any>()),
  useDraftLock: () => ({ lock: null, loaded: true, isMine: true, claimable: false, readOnly: false, closed: false, viewers: [], markLocked: vi.fn(), setUnsaved: vi.fn(), release: vi.fn() }),
}))
vi.mock('@/hooks/useEditSession', () => ({ useEditSession: () => ({ sessionId: null, save: vi.fn(), cancel: vi.fn() }) }))

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

import NewMessagePage from '@admin/app/(admin)/admin/marketing/messaging/new/page'

const campaign = {
  status: 'draft', title: 'News', subject: '', template_key: 'library', wizard_step: 2, audience_type: 'all', audience_filter: {},
  channels: { push: { title: 'Hi {firstName}, new in store', body: 'Have a look' } },
}

describe('new message page', () => {
  beforeEach(() => {
    region = undefined
    window.history.replaceState(null, '', '/admin/marketing/messaging/new?draftId=d1')
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (url === '/api/admin/mailer/d1' ? { campaign } : {}) })))
  })

  it("greets a neutral customer in the preview of a store abroad, India's as it was", async () => {
    render(asAdmin(<NewMessagePage />, ['mailer:read', 'mailer:write']))
    expect(await screen.findAllByText('Hi Priya, new in store')).not.toHaveLength(0)
    cleanup()
    region = GERMANY
    render(asAdmin(<NewMessagePage />, ['mailer:read', 'mailer:write']))
    expect(await screen.findAllByText('Hi Alex, new in store')).not.toHaveLength(0)
    expect(screen.queryByText(/Priya/)).not.toBeInTheDocument()
  })

  const calls = (path: string) => vi.mocked(fetch).mock.calls.filter(([url]) => String(url) === path)
  const reopen = (saved: Record<string, unknown>) => {
    const recipients = [{ first_name: 'Meera', email: 'meera@example.com', phone: null }]
    const answers: Record<string, unknown> = { '/api/admin/mailer/d1': { campaign: { ...campaign, wizard_step: 3, ...saved } }, '/api/admin/mailer/audience-preview': { count: 1, listed: 1, recipients } }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => answers[url] ?? {} })))
    return render(asAdmin(<NewMessagePage />, ['mailer:read', 'mailer:write']))
  }

  it('leaves no draft behind until something is entered', async () => {
    window.history.replaceState(null, '', '/admin/marketing/messaging/new')
    localStorage.clear()
    vi.useFakeTimers()
    try {
      render(asAdmin(<NewMessagePage />, ['mailer:read', 'mailer:write']))
      await act(() => vi.advanceTimersByTimeAsync(4000))
      expect(calls('/api/admin/mailer/draft')).toHaveLength(0)
      fireEvent.click(screen.getAllByRole('checkbox').at(-1)!)
      await act(() => vi.advanceTimersByTimeAsync(4000))
      expect(calls('/api/admin/mailer/draft')).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("shows a planned time on the store's clock, wherever the browser is", async () => {
    reopen({ scheduled_at: '2099-12-28T04:30:00.000Z' })
    expect(await screen.findByText('28 Dec 2099, 10:00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Send now' })).toBeDisabled()
  })

  it('cannot schedule a time that is over', async () => {
    reopen({ scheduled_at: '2020-01-01T04:30:00.000Z' })
    expect(await screen.findByRole('alert')).toHaveTextContent('This time is over. Pick a later one.')
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeDisabled()
  })

  it('asks before "Send now" and names the one customer of a reopened draft', async () => {
    confirm.mockResolvedValue(false)
    reopen({ audience_type: 'specific_user', audience_filter: { userId: 'u1' } })
    expect(await screen.findByText('Meera · meera@example.com')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Send “News” now?', message: expect.stringContaining('Recipients: 1.') })))
    expect(calls('/api/admin/mailer/d1/send')).toHaveLength(0)
    confirm.mockResolvedValue(true)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send now' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(calls('/api/admin/mailer/d1/send')).toHaveLength(1))
  })
})
