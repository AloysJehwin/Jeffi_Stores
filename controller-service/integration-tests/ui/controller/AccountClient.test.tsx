import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const webauthn = vi.hoisted(() => ({
  passkeysSupported: vi.fn(() => true),
  defaultPasskeyName: vi.fn(() => 'Chrome on macOS'),
  createPasskey: vi.fn<(...a: any[]) => any>(),
  PasskeyCancelled: class PasskeyCancelled extends Error {},
  postJson: async (url: string, body: unknown) => {
    const res = await fetch(url, { method: 'POST', body: JSON.stringify(body) })
    const data = await res.json()
    if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status })
    return data
  },
}))
vi.mock('@/lib/client/webauthn', () => webauthn)

import AccountClient from '@controller/app/(controller)/controller/settings/AccountClient'

const fetchMock = vi.fn<(...a: any[]) => any>()
const res = (ok: boolean, data: any) => ({ ok, status: ok ? 200 : 400, json: async () => data })
const assign = vi.fn()

const passkey = (id: string, name: string) => ({ id, name, created_at: '2026-11-01T00:00:00Z', last_used_at: null, backed_up: false, usableHere: true })
const profile = (over: any = {}) => ({
  user: { id: 'u1', email: 'nina@jeffistores.in', name: 'Nina', github_login: null, role: 'manager', owner: false, onboarded_at: '2026-11-01T00:00:00Z', last_sign_in_at: null, access_expires_at: null },
  passkeys: [passkey('p1', 'Work laptop'), passkey('p2', 'Phone')],
  totp: { enabled: false, enrolledAt: null },
  recovery: { remaining: 8 },
  sessions: [
    { id: 's1', created_at: '2026-11-28T00:00:00Z', last_seen_at: '2026-11-29T00:00:00Z', expires_at: '2026-12-01T00:00:00Z', user_agent: 'Chrome on macOS', ip_address: '1.2.3.4', methods: ['passkey'], current: true },
    { id: 's2', created_at: '2026-11-27T00:00:00Z', last_seen_at: null, expires_at: '2026-12-01T00:00:00Z', user_agent: 'Safari on iOS', ip_address: null, methods: ['totp'], current: false },
  ],
  passkeysHere: true,
  ...over,
})
const body = (i: number) => JSON.parse(fetchMock.mock.calls[i][1].body)

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('location', { ...window.location, assign })
  webauthn.passkeysSupported.mockReturnValue(true)
})

describe('AccountClient', () => {
  it('renders every section from the profile', async () => {
    fetchMock.mockResolvedValueOnce(res(true, profile({ user: { ...profile().user, owner: true } })))
    render(<AccountClient />)
    expect(await screen.findByText('nina@jeffistores.in')).toBeInTheDocument()
    expect(screen.getByText('Manager')).toBeInTheDocument()
    expect(screen.getByText('Bootstrap owner')).toBeInTheDocument()
    expect(screen.getByText('Work laptop')).toBeInTheDocument()
    expect(screen.getByText('Not set up')).toBeInTheDocument()
    expect(screen.getByText('8 codes left')).toBeInTheDocument()
    expect(screen.getByText('This device')).toBeInTheDocument()
    expect(screen.getByText('Safari on iOS')).toBeInTheDocument()
  })

  it('saves the GitHub username', async () => {
    fetchMock.mockResolvedValueOnce(res(true, profile())).mockResolvedValueOnce(res(true, { ok: true })).mockResolvedValueOnce(res(true, profile()))
    render(<AccountClient />)
    await screen.findByText('Needed for GitHub access grants.')
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[1])
    fireEvent.change(screen.getByLabelText('GitHub username'), { target: { value: ' octo-cat ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(3))
    expect(body(1)).toEqual({ githubLogin: 'octo-cat' })
  })

  it('disables Remove when only one passkey is left', async () => {
    fetchMock.mockResolvedValueOnce(res(true, profile({ passkeys: [passkey('p1', 'Only key')] })))
    render(<AccountClient />)
    expect(await screen.findByText('Only key')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled()
  })

  it('signs out everywhere with includeThis and goes to /login', async () => {
    fetchMock.mockResolvedValueOnce(res(true, profile())).mockResolvedValueOnce(res(true, { signedOut: true }))
    render(<AccountClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out everywhere' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm sign out everywhere' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(fetchMock.mock.calls[1][0]).toBe('/api/controller/profile/sessions')
    expect(fetchMock.mock.calls[1][1].method).toBe('DELETE')
    expect(body(1)).toEqual({ includeThis: true })
  })

  it('shows new recovery codes once after the POST', async () => {
    fetchMock
      .mockResolvedValueOnce(res(true, profile()))
      .mockResolvedValueOnce(res(true, { recovery_codes: ['AAAAA-11111', 'BBBBB-22222'] }))
      .mockResolvedValueOnce(res(true, profile({ recovery: { remaining: 2 } })))
    render(<AccountClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'Make new codes' }))
    expect(await screen.findByText('AAAAA-11111')).toBeInTheDocument()
    expect(screen.getByText(/previous codes no longer work/)).toBeInTheDocument()
    expect(fetchMock.mock.calls[1][0]).toBe('/api/controller/profile/recovery-codes')
    expect(await screen.findByText('2 codes left')).toBeInTheDocument()
  })

  it('adds a passkey through the registration ceremony', async () => {
    webauthn.createPasskey.mockResolvedValue({ id: 'cred' })
    fetchMock
      .mockResolvedValueOnce(res(true, profile()))
      .mockResolvedValueOnce(res(true, { challengeId: 'r1', options: { challenge: 'x' } }))
      .mockResolvedValueOnce(res(true, { ok: true, id: 'p3', name: 'Chrome on macOS' }))
      .mockResolvedValueOnce(res(true, profile()))
    render(<AccountClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add a passkey' }))
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(4))
    expect(body(2)).toEqual({ challengeId: 'r1', response: { id: 'cred' }, name: 'Chrome on macOS' })
  })

  it('shows the server message when a passkey cannot be removed', async () => {
    fetchMock.mockResolvedValueOnce(res(true, profile())).mockResolvedValueOnce(res(false, { error: 'You need at least one passkey.' }))
    render(<AccountClient />)
    await screen.findByText('Work laptop')
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You need at least one passkey.')
  })

  it('shows the role’s permissions read-only on the profile section', async () => {
    fetchMock.mockResolvedValueOnce(res(true, profile({ user: { ...profile().user, scopes: ['overview:read', 'billing:read', 'billing:write', 'access:approve'], customScopes: false } })))
    render(<AccountClient section="profile" />)
    const list = await screen.findByRole('list', { name: 'Your permissions' })
    expect(list).toHaveTextContent('Billing')
    expect(list).toHaveTextContent('Read & write')
    expect(list).toHaveTextContent('Approve cloud access')
    expect(screen.getByText('From your Manager role. A team manager can change them.')).toBeInTheDocument()
    expect(screen.getByText(/can't be changed here/)).toBeInTheDocument()
    expect(screen.queryByText('Passkeys')).toBeNull()
    expect(screen.queryByText('Sessions')).toBeNull()
  })

  it('says when the permissions are the member’s own set', async () => {
    fetchMock.mockResolvedValueOnce(res(true, profile({ user: { ...profile().user, scopes: ['pricing:read'], customScopes: true } })))
    render(<AccountClient section="profile" />)
    expect(await screen.findByText(/Your own set, changed from the Manager role/)).toBeInTheDocument()
  })

  it('shows only the sign-in methods on the security section', async () => {
    fetchMock.mockResolvedValueOnce(res(true, profile()))
    render(<AccountClient section="security" />)
    expect(await screen.findByText('Work laptop')).toBeInTheDocument()
    expect(screen.getByText('Recovery codes')).toBeInTheDocument()
    expect(screen.queryByText('Safari on iOS')).toBeNull()
    expect(screen.queryByText('Nina')).toBeNull()
  })

  it('shows only the devices on the sessions section', async () => {
    fetchMock.mockResolvedValueOnce(res(true, profile()))
    render(<AccountClient section="sessions" />)
    expect(await screen.findByText('Safari on iOS')).toBeInTheDocument()
    expect(screen.queryByText('Work laptop')).toBeNull()
  })
})
