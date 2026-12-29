import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const confirmFn = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirmFn }))
vi.mock('@/lib/client/webauthn', () => ({
  createPasskey: vi.fn(),
  defaultPasskeyName: () => 'Chrome on macOS',
  PasskeyCancelled: class PasskeyCancelled extends Error {},
}))

import AccountSecurityPanel from '@/components/admin/security/AccountSecurityPanel'

const policy = { allowedMethods: ['passkey', 'totp', 'phone', 'email_otp'], requirePasskeyRoles: [], minFactors: 1, passkeyTwoFactor: true, stepUp: [], stepUpMinutes: 10 }
const overview = (o: Record<string, any> = {}) => ({
  methods: {
    passkey: { passkeys: [{ id: 'p1', name: 'Work laptop', created_at: '2026-03-05T00:00:00Z', last_used_at: null, device_type: 'singleDevice', backed_up: false, usableHere: true }] },
    totp: { enabled: true, enrolledAt: '2026-03-06T00:00:00Z' },
    phone: { verified: false, number: null, on: false },
    email_otp: { address: 'a@b.test', on: true },
    recovery_code: { remaining: 8 },
  },
  order: ['passkey', 'totp', 'email_otp'],
  policy,
  policyCustomised: false,
  policyUpdatedAt: null,
  passkeysHere: true,
  session: { methods: ['email_otp', 'totp'], stepUpAt: null, signedInAt: '2026-03-07T00:00:00Z' },
  ...o,
})
const ok = (d: any) => ({ ok: true, json: async () => d })
const fetchMock = vi.fn<(...a: any[]) => any>()

beforeEach(() => {
  fetchMock.mockReset()
  confirmFn.mockResolvedValue(true)
  vi.stubGlobal('fetch', fetchMock)
})

describe('AccountSecurityPanel', () => {
  it('renders passkeys, authenticator, recovery codes and the session', async () => {
    fetchMock.mockResolvedValue(ok(overview()))
    render(<AccountSecurityPanel />)
    expect(await screen.findByText('Work laptop')).toBeInTheDocument()
    expect(screen.getByText(/Never used/)).toBeInTheDocument()
    expect(screen.getByText(/This device/)).toBeInTheDocument()
    expect(screen.getByText(/Enabled/)).toBeInTheDocument()
    expect(screen.getByText('8')).toBeInTheDocument()
    expect(screen.getByText('Signed in with Email code + Authenticator app')).toBeInTheDocument()
    expect(screen.getByText('Verify a mobile number in Settings › Account first')).toBeInTheDocument()
    expect(screen.getByText('Sign-in policy')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save policy' })).not.toBeInTheDocument()
  })

  it('removes a passkey after confirming', async () => {
    fetchMock.mockResolvedValue(ok(overview()))
    render(<AccountSecurityPanel />)
    await screen.findByText('Work laptop')
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0])
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[0] === '/api/admin/account/security/passkeys/p1' && c[1]?.method === 'DELETE')).toBe(true))
  })

  it('PUTs the new order', async () => {
    fetchMock.mockResolvedValue(ok(overview()))
    render(<AccountSecurityPanel />)
    await screen.findByText('Work laptop')
    fireEvent.click(screen.getByRole('button', { name: 'Move Authenticator app up' }))
    await waitFor(() => {
      const put = fetchMock.mock.calls.find(c => c[1]?.method === 'PUT')
      expect(put).toBeTruthy()
      expect(JSON.parse(put![1].body)).toEqual({ methods: ['totp', 'passkey', 'email_otp'] })
    })
  })

  it('shows a server error inline', async () => {
    fetchMock.mockResolvedValueOnce(ok(overview())).mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Add another before removing this one.' }) })
    render(<AccountSecurityPanel />)
    await screen.findByText('Work laptop')
    fireEvent.click(screen.getByRole('button', { name: 'Move Passkey down' }))
    expect(await screen.findByText('Add another before removing this one.')).toBeInTheDocument()
  })
})
