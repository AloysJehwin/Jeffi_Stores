import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
const confirm = vi.fn<(...a: any[]) => Promise<boolean>>()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))

import DispatchCampaignButton from '@/components/admin/DispatchCampaignButton'

const draft = { id: 'c1', title: 'Diwali offers', template_key: 'library', channels: { email: { slug: 'offer' } } }
const press = () => fireEvent.click(screen.getByRole('button', { name: 'Send now' }))

describe('DispatchCampaignButton', () => {
  let audience: Record<string, unknown>
  let answer: { ok: boolean; status: number; json: () => Promise<unknown> }
  const sent = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/send'))

  beforeEach(() => {
    vi.clearAllMocks()
    canWrite = true
    confirm.mockResolvedValue(true)
    audience = { count: 1234 }
    answer = { ok: true, status: 200, json: async () => ({ queued: true }) }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/send')) return answer
      const campaign = { ...draft, audience_type: 'segment', audience_filter: { segment: 'vip' } }
      return { ok: true, status: 200, json: async () => (url.endsWith('/audience-preview') ? audience : { campaign }) }
    }))
  })

  it('is not there without mailer:write, nor for a message with nothing to send', () => {
    canWrite = false
    const { container, rerender } = render(<DispatchCampaignButton message={draft} />)
    expect(container.firstChild).toBeNull()
    canWrite = true
    rerender(<DispatchCampaignButton message={{ ...draft, channels: {} }} />)
    expect(container.firstChild).toBeNull()
    rerender(<DispatchCampaignButton message={{ ...draft, template_key: 'promotion', channels: null }} />)
    expect(screen.getByRole('button', { name: 'Send now' })).toBeEnabled()
  })

  it('asks first, naming the message and its recipients, and sends on a yes', async () => {
    render(<DispatchCampaignButton message={draft} />)
    press()
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Send “Diwali offers” now?', message: expect.stringContaining('Recipients: 1,234.') }))
    const preview = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith('/audience-preview'))!
    expect(JSON.parse((preview[1] as RequestInit).body as string)).toMatchObject({ audience_type: 'segment', audience_filter: { segment: 'vip' }, push: false })
    expect(sent()).toHaveLength(1)
    expect(sent()[0][0]).toBe('/api/admin/mailer/c1/send')
    expect(JSON.parse((sent()[0][1] as RequestInit).body as string)).toEqual({ dispatchNow: true })
    expect(screen.getByRole('button', { name: 'Queuing…' })).toBeDisabled()
  })

  it('sends nothing on a no', async () => {
    confirm.mockResolvedValue(false)
    render(<DispatchCampaignButton message={draft} />)
    press()
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send now' })).toBeEnabled())
    expect(sent()).toHaveLength(0)
  })

  it('says so when nobody would get it, and asks nothing', async () => {
    audience = { count: 0 }
    render(<DispatchCampaignButton message={draft} />)
    press()
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('No customers match this filter', 'error'))
    expect(confirm).not.toHaveBeenCalled()
    expect(sent()).toHaveLength(0)
  })

  it("shows the server's reason and stays usable", async () => {
    answer = { ok: false, status: 423, json: async () => ({ error: 'Asha is editing' }) }
    render(<DispatchCampaignButton message={draft} />)
    press()
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Asha is editing', 'error'))
    expect(screen.getByRole('button', { name: 'Send now' })).toBeEnabled()
    expect(refresh).not.toHaveBeenCalled()
  })

  // The list used to send every draft whose planned time was over as soon as anybody opened it.
  it('never sends by itself, whatever time the message holds', async () => {
    const overdue = { ...draft, status: 'draft', scheduled_at: '2020-01-01T00:00:00Z' }
    render(<DispatchCampaignButton message={overdue} />)
    await new Promise(r => setTimeout(r, 20))
    expect(fetch).not.toHaveBeenCalled()
  })
})
