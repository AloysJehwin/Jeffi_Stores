import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import TeamMembersClient from '@controller/app/(controller)/controller/team/TeamMembersClient'

const base = { invited_by_email: null, invited_at: '2026-11-01T00:00:00Z', invite_expires_at: null, access_expires_at: null, onboarded_at: null, last_sign_in_at: null, passkeys: 1, totp: false }
const member = (o: any) => ({ ...base, name: null, status: 'active', owner: false, ...o })
const data: any = {
  me: { id: 'me', role: 'administrator' },
  assignableRoles: ['manager', 'developer', 'viewer'],
  members: [
    member({ id: 'o1', email: 'owner@x.test', role: 'administrator', owner: true }),
    member({ id: 'me', email: 'me@x.test', role: 'administrator' }),
    member({ id: 'u1', email: 'dev@x.test', name: 'Dev Dana', role: 'developer' }),
    member({ id: 'u2', email: 'gone@x.test', role: 'viewer', status: 'removed' }),
  ],
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({ ok: true, json: async () => (init?.method ? { member: {} } : data) }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('TeamMembersClient', () => {
  it('renders members and hides removed ones until toggled', () => {
    render(<TeamMembersClient initial={data} />)
    expect(screen.getByText('Dev Dana')).toBeInTheDocument()
    expect(screen.queryByText('gone@x.test')).toBeNull()
    fireEvent.click(screen.getByLabelText('Show removed'))
    expect(screen.getByText('gone@x.test')).toBeInTheDocument()
  })

  it('gives owner and own rows no actions', () => {
    render(<TeamMembersClient initial={data} />)
    expect(screen.getAllByRole('button', { name: 'Suspend' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Change role' })).toHaveLength(1)
  })

  it('hides invite and actions without team write', () => {
    render(<TeamMembersClient initial={{ ...data, assignableRoles: [] }} />)
    expect(screen.queryByRole('button', { name: /Invite member/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Suspend' })).toBeNull()
  })

  it('opens the invite dialog from /team?invite=1, only for a member who may invite', () => {
    window.history.pushState({}, '', '/team?invite=1')
    const { unmount } = render(<TeamMembersClient initial={{ ...data, assignableRoles: [] }} />)
    expect(screen.queryByRole('button', { name: 'Send invitation' })).toBeNull()
    unmount()
    render(<TeamMembersClient initial={data} />)
    expect(screen.getByRole('button', { name: 'Send invitation' })).toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })

  it('posts the invitation body', async () => {
    render(<TeamMembersClient initial={data} />)
    fireEvent.click(screen.getByRole('button', { name: /Invite member/ }))
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'new@x.test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/controller/team/members', expect.objectContaining({ method: 'POST' })))
    const init = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1]
    expect(JSON.parse(init.body)).toEqual({ email: 'new@x.test', role: 'viewer' })
  })

  it('offboards after confirming', async () => {
    render(<TeamMembersClient initial={data} />)
    fireEvent.click(screen.getByRole('button', { name: 'Offboard' }))
    const dlg = screen.getByRole('dialog')
    expect(dlg).toHaveTextContent(/revokes every cloud grant/)
    expect(fetchMock.mock.calls.some(c => c[1]?.method === 'DELETE')).toBe(false)
    fireEvent.click(within(dlg).getByRole('button', { name: 'Offboard' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/controller/team/members/u1', expect.objectContaining({ method: 'DELETE' })))
  })

  describe('certificates', () => {
    const cert = (o: any) => ({ serial: 'S1', expires_at: new Date(Date.now() + 200 * 86_400_000).toISOString(), revoked_at: null, downloaded: true, ...o })
    const withCert = (certificate: any, extra: any = {}) => ({ ...data, members: [member({ id: 'u1', email: 'dev@x.test', role: 'developer', status: 'suspended', certificate, ...extra })] })

    it.each([
      [null, 'No certificate'],
      [cert({ revoked_at: '2026-11-01T00:00:00Z' }), 'Revoked'],
      [cert({ expires_at: new Date(Date.now() - 86_400_000).toISOString() }), 'Expired'],
      [cert({ expires_at: new Date(Date.now() + 5 * 86_400_000).toISOString() }), 'Expires soon'],
      [cert({}), 'Active'],
      [cert({ downloaded: false }), 'Pending Download'],
    ])('shows %# as %s', (c, label) => {
      render(<TeamMembersClient initial={withCert(c)} />)
      expect(screen.getByText(label)).toBeInTheDocument()
    })

    it('re-issues with a POST and revokes with a DELETE after confirming', async () => {
      const first = render(<TeamMembersClient initial={withCert(cert({}))} />)
      fireEvent.click(screen.getByRole('button', { name: 'Re-issue certificate' }))
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/controller/team/members/u1/certificate', expect.objectContaining({ method: 'POST' })))
      // The re-issue reloads the list from the (mocked) API; start the revoke from a fresh render.
      first.unmount()
      render(<TeamMembersClient initial={withCert(cert({}))} />)
      fireEvent.click(screen.getByRole('button', { name: 'Revoke certificate' }))
      const dlg = screen.getByRole('dialog')
      expect(fetchMock.mock.calls.some(c => c[1]?.method === 'DELETE')).toBe(false)
      fireEvent.click(within(dlg).getByRole('button', { name: 'Revoke' }))
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/controller/team/members/u1/certificate', expect.objectContaining({ method: 'DELETE' })))
    })

    it('offers no revoke for a member without a live certificate', () => {
      render(<TeamMembersClient initial={withCert(null)} />)
      expect(screen.getByRole('button', { name: 'Re-issue certificate' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Revoke certificate' })).toBeNull()
    })

    it('hides the actions without team write and for removed members', () => {
      const { unmount } = render(<TeamMembersClient initial={{ ...withCert(cert({})), assignableRoles: [] }} />)
      expect(screen.queryByRole('button', { name: 'Re-issue certificate' })).toBeNull()
      unmount()
      render(<TeamMembersClient initial={withCert(cert({}), { status: 'removed' })} />)
      fireEvent.click(screen.getByLabelText('Show removed'))
      expect(screen.queryByRole('button', { name: 'Re-issue certificate' })).toBeNull()
      expect(screen.queryByText('Active')).toBeNull()
    })
  })
})

describe('TeamMembersClient: GitHub username', () => {
  it('shows who has none and saves one', async () => {
    render(<TeamMembersClient initial={data} />)
    fireEvent.click(screen.getByRole('button', { name: 'GitHub username' }))
    const dlg = screen.getByRole('dialog')
    fireEvent.change(within(dlg).getByLabelText(/Their GitHub username/), { target: { value: '@octo' } })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/controller/team/members/u1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ githubLogin: 'octo' }) })))
  })

  it('opens the dialog from /team?github=<id>', () => {
    window.history.pushState({}, '', '/team?tab=members&github=u1')
    render(<TeamMembersClient initial={data} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('dev@x.test')
    window.history.pushState({}, '', '/')
  })
})
