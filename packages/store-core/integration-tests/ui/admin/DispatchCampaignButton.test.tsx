import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))

import DispatchCampaignButton from '@/components/admin/DispatchCampaignButton'

describe('DispatchCampaignButton', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    canWrite = true
    fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue({ status: 200, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('renders nothing without mailer:write', () => {
    canWrite = false
    const { container } = render(<DispatchCampaignButton id="c1" />)
    expect(container.firstChild).toBeNull()
  })

  it('dispatches now, shows Sent! and refreshes the page', async () => {
    render(<DispatchCampaignButton id="c1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Dispatch' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sent!' })).toBeDisabled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/admin/mailer/c1/send')
    expect(JSON.parse(init.body)).toEqual({ dispatchNow: true })
    expect(refresh).toHaveBeenCalled()
  })

  it('toasts the lock error on 423 and stays dispatchable', async () => {
    fetchMock.mockResolvedValue({ status: 423, json: async () => ({ error: 'Asha is editing' }) })
    render(<DispatchCampaignButton id="c1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Dispatch' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Asha is editing', 'error'))
    expect(screen.getByRole('button', { name: 'Dispatch' })).toBeEnabled()
    expect(refresh).not.toHaveBeenCalled()
  })

  // It used to send every draft whose planned time was over as soon as the list was opened.
  it('sends nothing until it is pressed', async () => {
    render(<DispatchCampaignButton id="c2" />)
    await new Promise(r => setTimeout(r, 20))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
