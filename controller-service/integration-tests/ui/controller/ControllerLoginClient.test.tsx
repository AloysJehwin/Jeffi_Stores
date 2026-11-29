import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const webauthn = vi.hoisted(() => ({
  passkeysSupported: vi.fn(() => true),
  getPasskeyAssertion: vi.fn<(...a: any[]) => any>(),
  PasskeyCancelled: class PasskeyCancelled extends Error {},
  postJson: async (url: string, body: unknown) => {
    const res = await fetch(url, { method: 'POST', body: JSON.stringify(body) })
    const data = await res.json()
    if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status })
    return data
  },
}))
vi.mock('@/lib/client/webauthn', () => webauthn)

import ControllerLoginClient from '@controller/app/(controller-auth)/controller-login/ControllerLoginClient'

const fetchMock = vi.fn<(...a: any[]) => any>()
const res = (ok: boolean, data: any) => ({ ok, json: async () => data })
const replace = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  webauthn.passkeysSupported.mockReturnValue(true)
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('location', { ...window.location, replace })
})

describe('ControllerLoginClient', () => {
  it('email code, then authenticator code, then redirects to next', async () => {
    fetchMock
      .mockResolvedValueOnce(res(true, { sent: true }))
      .mockResolvedValueOnce(res(true, { mfa_required: true, ticket: 't1', methods: ['totp'] }))
      .mockResolvedValueOnce(res(true, { success: true }))
    render(<ControllerLoginClient next="/controller/instances" />)
    fireEvent.change(screen.getByLabelText('Owner email'), { target: { value: 'admin@jeffistores.in' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
    fireEvent.change(await screen.findByLabelText(/6-digit code sent to/), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.change(await screen.findByLabelText('Enter the 6-digit code from your authenticator app'), { target: { value: '654321' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify and Continue' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/controller/instances'))
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ ticket: 't1', code: '654321' })
  })

  it('signs in with a passkey', async () => {
    webauthn.getPasskeyAssertion.mockResolvedValue({ id: 'cred' })
    fetchMock.mockResolvedValueOnce(res(true, { challengeId: 'c1', options: { challenge: 'x' } })).mockResolvedValueOnce(res(true, { success: true }))
    render(<ControllerLoginClient next="/" />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'))
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ challengeId: 'c1', response: { id: 'cred' } })
  })

  it('shows the server error in a banner', async () => {
    fetchMock.mockResolvedValueOnce(res(false, { error: 'This account cannot use the controller.' }))
    render(<ControllerLoginClient next="/" />)
    fireEvent.change(screen.getByLabelText('Owner email'), { target: { value: 'x@y.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This account cannot use the controller.')
  })

  it('stays silent when the passkey prompt is closed', async () => {
    webauthn.getPasskeyAssertion.mockRejectedValue(new webauthn.PasskeyCancelled())
    fetchMock.mockResolvedValueOnce(res(true, { challengeId: 'c1', options: {} }))
    render(<ControllerLoginClient next="/" />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }))
    await waitFor(() => expect(webauthn.getPasskeyAssertion).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
