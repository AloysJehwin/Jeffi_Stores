import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const webauthn = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = 'test-client'
  return {
  passkeysSupported: vi.fn(() => true),
  defaultPasskeyName: vi.fn(() => 'Chrome on macOS'),
  getPasskeyAssertion: vi.fn<(...a: any[]) => any>(),
  createPasskey: vi.fn<(...a: any[]) => any>(),
  PasskeyCancelled: class PasskeyCancelled extends Error {},
  postJson: async (url: string, body: unknown) => {
    const res = await fetch(url, { method: 'POST', body: JSON.stringify(body) })
    const data = await res.json()
    if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status })
    return data
  },
  }
})
const google = vi.hoisted(() => ({ openGoogleOAuthPopup: vi.fn<(...a: any[]) => any>(), consumeGoogleRedirect: vi.fn<() => any>(() => null) }))
vi.mock('@/lib/client/webauthn', () => webauthn)
vi.mock('@/lib/client/google-oauth-popup', () => google)

import ControllerLoginClient from '@controller/app/(controller-auth)/controller-login/ControllerLoginClient'
import ControllerLoginPage from '@controller/app/(controller-auth)/controller-login/page'

const fetchMock = vi.fn<(...a: any[]) => any>()
const res = (ok: boolean, data: any, status = ok ? 200 : 400) => ({ ok, status, json: async () => data })
const replace = vi.fn()
const body = (i: number) => JSON.parse(fetchMock.mock.calls[i][1].body)

const ob = (step: string, extra: any = {}) => ({ onboarding: true, ticket: 'ob1', step, email: 'new@jeffistores.in', name: '', role: 'viewer', passkeys: 0, totp: false, termsVersion: '2026-11', ...extra })

beforeEach(() => {
  vi.clearAllMocks()
  // clearAllMocks keeps queued once-values: a response one test leaves unused would answer the next test's first call.
  for (const m of [fetchMock, google.openGoogleOAuthPopup, webauthn.getPasskeyAssertion, webauthn.createPasskey]) m.mockReset()
  webauthn.passkeysSupported.mockReturnValue(true)
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('location', { ...window.location, replace })
})

describe('ControllerLoginClient', () => {
  it('email code, then authenticator code, then redirects to next', async () => {
    fetchMock
      .mockResolvedValueOnce(res(true, { sent: true, to: 'a***@jeffistores.in', retryAfter: 0 }))
      .mockResolvedValueOnce(res(true, { mfa_required: true, ticket: 't1', methods: ['totp'] }))
      .mockResolvedValueOnce(res(true, { success: true, next: '/' }))
    render(<ControllerLoginClient next="/controller/instances" />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'admin@jeffistores.in' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
    fireEvent.change(await screen.findByLabelText(/6-digit code sent to/), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.change(await screen.findByLabelText('Enter the 6-digit code from your authenticator app'), { target: { value: '654321' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify and Continue' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/controller/instances'))
    expect(body(0)).toEqual({ email: 'admin@jeffistores.in' })
    expect(body(1)).toEqual({ email: 'admin@jeffistores.in', code: '123456' })
    expect(body(2)).toEqual({ ticket: 't1', code: '654321', method: 'totp' })
  })

  it('has no passkey-only sign-in on the identity step', () => {
    render(<ControllerLoginClient next="/" />)
    expect(screen.queryByRole('button', { name: /sign in with a passkey/i })).not.toBeInTheDocument()
  })

  it('Continue with Google posts the token, then asks for the second factor', async () => {
    google.openGoogleOAuthPopup.mockResolvedValue({ accessToken: 'g-token', error: null })
    fetchMock.mockResolvedValueOnce(res(true, { mfa_required: true, ticket: 'tg', methods: ['passkey', 'totp'] }))
    render(<ControllerLoginClient next="/" />)
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(await screen.findByRole('button', { name: 'Use your passkey' })).toBeInTheDocument()
    expect(google.openGoogleOAuthPopup).toHaveBeenCalledWith(expect.objectContaining({ clientId: 'test-client' }))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/controller/auth/google')
    expect(body(0)).toEqual({ accessToken: 'g-token' })
  })

  it('a closed Google popup is silent; a failed one shows the error', async () => {
    render(<ControllerLoginClient next="/" />)
    google.openGoogleOAuthPopup.mockResolvedValueOnce({ accessToken: null, error: 'popup_closed' })
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    await waitFor(() => expect(google.openGoogleOAuthPopup).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    // The button stays disabled until the first attempt settles; a click before then is ignored.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeEnabled())
    fetchMock.mockResolvedValueOnce(res(false, { error: 'Google sign-in failed' }, 401))
    google.openGoogleOAuthPopup.mockResolvedValueOnce({ accessToken: 'bad', error: null })
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Google sign-in failed')
  })

  it('an invite link sends the invite along with the Google token', async () => {
    google.openGoogleOAuthPopup.mockResolvedValue({ accessToken: 'g-token', error: null })
    fetchMock.mockResolvedValueOnce(res(true, ob('name')))
    render(<ControllerLoginClient next="/" invite="abcdefghijklmnopqrstuvwx" />)
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(await screen.findByLabelText('Your name')).toBeInTheDocument()
    expect(body(0)).toEqual({ accessToken: 'g-token', invite: 'abcdefghijklmnopqrstuvwx' })
  })

  it('invite flow sends the invite instead of an email', async () => {
    fetchMock
      .mockResolvedValueOnce(res(true, { sent: true, to: 'n***@jeffistores.in', retryAfter: 30, onboarding: true }))
      .mockResolvedValueOnce(res(true, ob('name')))
    render(<ControllerLoginClient next="/" invite="abcdefghijklmnopqrstuvwx" />)
    expect(screen.getByText(/Welcome to the Jeffi controller/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }))
    fireEvent.change(await screen.findByLabelText(/6-digit code sent to/), { target: { value: '111222' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByLabelText('Your name')).toBeInTheDocument()
    expect(body(0)).toEqual({ invite: 'abcdefghijklmnopqrstuvwx' })
    expect(body(1)).toEqual({ invite: 'abcdefghijklmnopqrstuvwx', code: '111222' })
  })

  it('recovery-code method posts method recovery_code', async () => {
    fetchMock
      .mockResolvedValueOnce(res(true, { sent: true, to: 'x', retryAfter: 0 }))
      .mockResolvedValueOnce(res(true, { mfa_required: true, ticket: 't2', methods: ['totp', 'recovery_code'] }))
      .mockResolvedValueOnce(res(true, { success: true, next: '/' }))
    render(<ControllerLoginClient next="/" />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
    fireEvent.change(await screen.findByLabelText(/6-digit code sent to/), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Use a recovery code' }))
    fireEvent.change(screen.getByLabelText('Enter one of your recovery codes'), { target: { value: 'abcde-12345' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use recovery code' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'))
    expect(body(2)).toEqual({ ticket: 't2', code: 'ABCDE-12345', method: 'recovery_code' })
  })

  it('walks the onboarding steps to the end and redirects', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn() } })
    webauthn.createPasskey.mockResolvedValue({ id: 'new-cred' })
    // Reach the wizard through the email-start/verify identity step.
    fetchMock.mockResolvedValueOnce(res(true, { sent: true, to: 'n***', retryAfter: 0 }))
    fetchMock
      .mockResolvedValueOnce(res(true, ob('name')))
      .mockResolvedValueOnce(res(true, ob('passkey', { name: 'Nina' })))
      .mockResolvedValueOnce(res(true, { challengeId: 'r1', options: { challenge: 'y' } }))
      .mockResolvedValueOnce(res(true, ob('totp', { passkeys: 1 })))
      .mockResolvedValueOnce(res(true, ob('recovery', { passkeys: 1 })))
      .mockResolvedValueOnce(res(true, { recovery_codes: ['AAAAA-11111', 'BBBBB-22222'] }))
      .mockResolvedValueOnce(res(true, ob('terms', { passkeys: 1 })))
      .mockResolvedValueOnce(res(true, { success: true, next: '/' }))

    render(<ControllerLoginClient next="/" />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@jeffistores.in' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
    fireEvent.change(await screen.findByLabelText(/6-digit code sent to/), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Nina' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Create a passkey' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Skip for now' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Show my recovery codes' }))
    expect(await screen.findByText('AAAAA-11111')).toBeInTheDocument()
    const cont = screen.getByRole('button', { name: 'Continue' })
    expect(cont).toBeDisabled()
    fireEvent.click(screen.getByLabelText('I saved these codes somewhere safe'))
    fireEvent.click(cont)

    fireEvent.click(await screen.findByLabelText(/accept these terms/))
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'))

    const calls = fetchMock.mock.calls.map(c => [c[0], JSON.parse(c[1].body)])
    expect(calls[2]).toEqual(['/api/controller/auth/onboarding-name', { ticket: 'ob1', name: 'Nina' }])
    expect(calls[3]).toEqual(['/api/controller/auth/onboarding-passkey', { ticket: 'ob1' }])
    expect(calls[4]).toEqual(['/api/controller/auth/onboarding-passkey', { ticket: 'ob1', challengeId: 'r1', response: { id: 'new-cred' }, name: 'Chrome on macOS' }])
    expect(calls[5]).toEqual(['/api/controller/auth/onboarding-totp', { ticket: 'ob1', skip: true }])
    expect(calls[7]).toEqual(['/api/controller/auth/onboarding-recovery', { ticket: 'ob1', confirm: true }])
    expect(calls[8]).toEqual(['/api/controller/auth/onboarding-terms', { ticket: 'ob1', accept: true }])
  })

  it('returns to the identity step when the setup session expired', async () => {
    fetchMock
      .mockResolvedValueOnce(res(true, { sent: true, to: 'n***', retryAfter: 0 }))
      .mockResolvedValueOnce(res(true, ob('name')))
      .mockResolvedValueOnce(res(false, { error: 'Setup session expired.' }, 401))
    render(<ControllerLoginClient next="/" />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@jeffistores.in' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
    fireEvent.change(await screen.findByLabelText(/6-digit code sent to/), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Nina' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign in again to continue where you left off')
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
  })

  it('shows the server error in a banner', async () => {
    fetchMock.mockResolvedValueOnce(res(false, { error: 'This account cannot use the controller.' }))
    render(<ControllerLoginClient next="/" />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'x@y.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This account cannot use the controller.')
  })

  it('shows a hint, not an error, when the second-factor passkey prompt is closed', async () => {
    webauthn.getPasskeyAssertion.mockRejectedValue(new webauthn.PasskeyCancelled())
    fetchMock
      .mockResolvedValueOnce(res(true, { sent: true, to: 'x', retryAfter: 0 }))
      .mockResolvedValueOnce(res(true, { mfa_required: true, ticket: 't3', methods: ['passkey', 'totp'] }))
      .mockResolvedValueOnce(res(true, { challengeId: 'c1', options: {} }))
    render(<ControllerLoginClient next="/" />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }))
    fireEvent.change(await screen.findByLabelText(/6-digit code sent to/), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Use your passkey' }))
    await waitFor(() => expect(webauthn.getPasskeyAssertion).toHaveBeenCalled())
    expect(await screen.findByRole('status')).toHaveTextContent('Choose another way below')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('ControllerLoginPage', () => {
  const next = async (raw: string) => (await ControllerLoginPage({ searchParams: Promise.resolve({ next: raw }) })).props.next

  it('goes back only to a page of the controller', async () => {
    expect(await next('/tenants/7?tab=billing')).toBe('/tenants/7?tab=billing')
    for (const raw of ['https://evil.example', '/\t/evil.example', '/.//evil.example', '/login?next=/x']) expect(await next(raw)).toBe('/')
  })
})
