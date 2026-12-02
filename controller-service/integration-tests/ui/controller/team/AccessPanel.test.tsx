import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import AccessPanel from '@controller/app/(controller)/controller/team/AccessPanel'

const plan = (system: string, label: string, state: string, o: any = {}) => ({ system, label, mode: 'dry_run', state, error: null, desired: [], grant: [], retry: [], revoke: [], replace: [], items: [], ...o })
const item = (o: any) => ({ grantId: null, origin: 'role', error: null, reason: null, attempts: 0, nextAttemptAt: null, ...o })

const overview = (o: any = {}): any => ({
  canWrite: true,
  canSetMode: true,
  modes: [
    { system: 'github', mode: 'dry_run', updated_by_email: 'admin@x.test', updated_at: '2026-12-01T10:00:00Z' },
    { system: 'azure', mode: 'live', updated_by_email: null, updated_at: null },
    { system: 'aws', mode: 'off', updated_by_email: null, updated_at: null },
  ],
  connectors: [
    { id: 'github', label: 'GitHub', configured: true, missing: [] },
    { id: 'azure', label: 'Azure', configured: true, missing: [] },
    { id: 'aws', label: 'AWS', configured: false, missing: ['AWS_SSO_INSTANCE'] },
  ],
  matrix: [{ role: 'developer', label: 'Developer', systems: { github: ['repo:acme/shop'], azure: ['Reader'], aws: [] } }],
  members: [
    {
      id: 'u1', email: 'dana@x.test', name: 'Dana Dev', role: 'developer', status: 'active', owner: false, github_login: 'dana',
      systems: [
        plan('github', 'GitHub', 'failed', { error: 'GitHub said no', items: [item({ target: 'repo:acme/shop', status: 'failed', grantId: 'g9', error: 'GitHub said no', attempts: 3 }), item({ target: 'repo:acme/api', status: 'to_grant' })] }),
        plan('azure', 'Azure', 'granted', { mode: 'live', items: [item({ target: 'Reader', status: 'granted', grantId: 'g1' })] }),
        plan('aws', 'AWS', 'off'),
      ],
    },
    { id: 'u2', email: 'root@x.test', name: null, role: 'owner', status: 'active', owner: true, github_login: null, systems: [plan('github', 'GitHub', 'skipped'), plan('azure', 'Azure', 'skipped'), plan('aws', 'AWS', 'skipped')] },
  ],
  ...o,
})

let fetchMock: ReturnType<typeof vi.fn>
let data: any
beforeEach(() => {
  data = overview()
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({ ok: true, json: async () => (init?.method ? {} : data) }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const posts = (m: string) => fetchMock.mock.calls.filter(c => c[1]?.method === m)

describe('AccessPanel', () => {
  it('renders members with per-system states and the system strip', async () => {
    render(<AccessPanel />)
    expect(await screen.findByText('Dana Dev')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
    expect(screen.getByText('GitHub said no')).toBeInTheDocument()
    expect(screen.getByText('Granted')).toBeInTheDocument()
    expect(screen.getAllByText('Owner: not managed')).toHaveLength(3)
    expect(screen.getByText('Not configured')).toBeInTheDocument()
    expect(screen.getByText(/AWS_SSO_INSTANCE/)).toBeInTheDocument()
    expect(screen.getByText(/admin@x.test/)).toBeInTheDocument()
  })

  it('expands a row to show items with errors and labels', async () => {
    render(<AccessPanel />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show dana@x.test details' }))
    expect(screen.getByText('acme/shop (collaborator)')).toBeInTheDocument()
    expect(screen.getByText('Would give')).toBeInTheDocument()
    expect(screen.getByText('3 attempts')).toBeInTheDocument()
    expect(screen.getByText('Reader')).toBeInTheDocument()
  })

  it('Retry on a failed item POSTs to the retry URL', async () => {
    render(<AccessPanel />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show dana@x.test details' }))
    fireEvent.click(screen.getByRole('button', { name: 'Retry acme/shop (collaborator)' }))
    await waitFor(() => expect(posts('POST')).toHaveLength(1))
    expect(posts('POST')[0][0]).toBe('/api/controller/team/access/grants/g9/retry')
  })

  it('Reconcile now POSTs the member id; everyone POSTs an empty body', async () => {
    render(<AccessPanel />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reconcile dana@x.test now' }))
    await waitFor(() => expect(posts('POST')).toHaveLength(1))
    expect(posts('POST')[0][0]).toBe('/api/controller/team/access/reconcile')
    expect(posts('POST')[0][1].body).toBe(JSON.stringify({ userId: 'u1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reconcile everyone' }))
    await waitFor(() => expect(posts('POST')).toHaveLength(2))
    expect(posts('POST')[1][1].body).toBe('{}')
  })

  it('switching to Live asks for confirmation, then PATCHes', async () => {
    render(<AccessPanel />)
    await screen.findByText('Dana Dev')
    fireEvent.click(within(screen.getByRole('group', { name: 'GitHub mode' })).getByRole('button', { name: 'Live' }))
    expect(posts('PATCH')).toHaveLength(0)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('give and take real access')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch to Live' }))
    await waitFor(() => expect(posts('PATCH')).toHaveLength(1))
    expect(posts('PATCH')[0][0]).toBe('/api/controller/team/access/settings')
    expect(posts('PATCH')[0][1].body).toBe(JSON.stringify({ system: 'github', mode: 'live' }))
  })

  it('Off applies directly without confirmation', async () => {
    render(<AccessPanel />)
    await screen.findByText('Dana Dev')
    fireEvent.click(within(screen.getByRole('group', { name: 'GitHub mode' })).getByRole('button', { name: 'Off' }))
    await waitFor(() => expect(posts('PATCH')).toHaveLength(1))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not switch an unconfigured connector to Live', async () => {
    render(<AccessPanel />)
    await screen.findByText('Dana Dev')
    fireEvent.click(within(screen.getByRole('group', { name: 'AWS mode' })).getByRole('button', { name: 'Live' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(posts('PATCH')).toHaveLength(0)
  })

  it('has no mode controls or write actions without permission', async () => {
    data = overview({ canWrite: false, canSetMode: false })
    render(<AccessPanel />)
    await screen.findByText('Dana Dev')
    expect(screen.queryByRole('group', { name: 'GitHub mode' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reconcile everyone' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reconcile dana@x.test now' })).toBeNull()
  })

  it('shows the role matrix when opened', async () => {
    render(<AccessPanel />)
    fireEvent.click(await screen.findByRole('button', { name: /What each role gets/ }))
    expect(screen.getByText('Developer')).toBeInTheDocument()
    expect(screen.getByText('acme/shop (collaborator)')).toBeInTheDocument()
  })

  it('shows certificates with what the rotation would do, and their actions', async () => {
    const withCerts = overview()
    withCerts.modes.push({ system: 'certificate', mode: 'dry_run', updated_by_email: null, updated_at: null })
    withCerts.members[0].certificate = { state: 'expiring', daysLeft: 12, action: 'rotate', certificate: { serial: 'ab', expires_at: '2026-12-14T00:00:00Z', revoked_at: null, downloaded: true } }
    withCerts.members[1].certificate = { state: 'owner', daysLeft: 200, action: null, certificate: null }
    data = withCerts
    render(<AccessPanel />)
    expect(await screen.findByText('Ending soon')).toBeInTheDocument()
    expect(screen.getByText('Ends in 12 days · Would rotate')).toBeInTheDocument()
    expect(screen.getByText('Owner: admin certificate')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: "Re-issue root@x.test's certificate" })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: "Re-issue dana@x.test's certificate" }))
    await waitFor(() => expect(posts('POST')).toHaveLength(1))
    expect(posts('POST')[0][0]).toBe('/api/controller/team/members/u1/certificate')
    fireEvent.click(screen.getByRole('button', { name: "Revoke dana@x.test's certificate" }))
    expect(posts('DELETE')).toHaveLength(0)
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }))
    await waitFor(() => expect(posts('DELETE')).toHaveLength(1))
    expect(posts('DELETE')[0][0]).toBe('/api/controller/team/members/u1/certificate')
  })

  it('switching certificate rotation to Live asks first', async () => {
    data.modes.push({ system: 'certificate', mode: 'dry_run', updated_by_email: null, updated_at: null })
    render(<AccessPanel />)
    await screen.findByText('Dana Dev')
    fireEvent.click(within(screen.getByRole('group', { name: 'Certificates mode' })).getByRole('button', { name: 'Live' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('issue real certificates')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch to Live' }))
    await waitFor(() => expect(posts('PATCH')).toHaveLength(1))
    expect(posts('PATCH')[0][1].body).toBe(JSON.stringify({ system: 'certificate', mode: 'live' }))
  })

  it('shows an error state when the load fails', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Forbidden' }) })
    render(<AccessPanel />)
    expect(await screen.findByText('Forbidden')).toBeInTheDocument()
  })
})
