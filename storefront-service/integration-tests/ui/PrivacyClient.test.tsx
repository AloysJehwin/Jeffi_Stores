import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// "Your data": the download button saves /api/user/data-export as a file and explains a refusal.
const auth = vi.hoisted(() => ({ user: { id: 'u1' } as any, isLoading: false }))
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
const toast = vi.hoisted(() => ({ showToast: vi.fn() }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => toast }))
vi.mock('@/components/i18n/LocaleRouting', () => ({ useLocaleRouter: () => router }))
vi.mock('@/components/i18n/LocaleLink', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/visitor/AccountMobileHeader', () => ({ default: () => null }))

import PrivacyClient from '@storefront/app/(storefront)/account/privacy/PrivacyClient'

describe('PrivacyClient', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    vi.clearAllMocks()
    auth.user = { id: 'u1' }
    auth.isLoading = false
    fetchMock = vi.fn<(...a: any[]) => any>()
    vi.stubGlobal('fetch', fetchMock)
    URL.createObjectURL = vi.fn(() => 'blob:my-data')
    URL.revokeObjectURL = vi.fn()
  })

  it('downloads the data as my-data.json and links the policy and account deletion', async () => {
    let saved = ''
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved = this.download
    })
    fetchMock.mockResolvedValue({ ok: true, status: 200, blob: async () => new Blob(['{}'], { type: 'application/json' }) })
    render(<PrivacyClient />)
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/legal/privacy-policy')
    expect(screen.getByRole('link', { name: 'Account deletion' })).toHaveAttribute('href', '/legal/account-deletion')

    fireEvent.click(screen.getByRole('button', { name: 'Download my data' }))
    await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith('Your data has been downloaded', 'success'))
    expect(fetchMock).toHaveBeenCalledWith('/api/user/data-export', { cache: 'no-store' })
    expect(click).toHaveBeenCalledTimes(1)
    expect(saved).toBe('my-data.json')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:my-data')
    click.mockRestore()
  })

  it('explains the hourly limit and other failures', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 429 }).mockResolvedValueOnce({ ok: false, status: 500 })
    render(<PrivacyClient />)
    const button = screen.getByRole('button', { name: 'Download my data' })
    fireEvent.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('several times in the last hour')
    fireEvent.click(button)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not prepare your data'))
    expect(toast.showToast).not.toHaveBeenCalled()
  })

  it('sends a signed-out visitor to sign in', () => {
    auth.user = null
    render(<PrivacyClient />)
    expect(router.push).toHaveBeenCalledWith('/login?redirect=/account/privacy')
    expect(screen.getByRole('button', { name: 'Download my data' })).toBeDisabled()
  })
})
