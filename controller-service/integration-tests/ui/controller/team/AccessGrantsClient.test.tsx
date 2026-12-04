import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import AccessGrantsClient from '@controller/app/(controller)/controller/team/AccessGrantsClient'

vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))

const grant = (o: any) => ({
  user_id: 'u1', user_email: 'dev@x.test', user_name: 'Dev Dana', connector: 'aws', target: 'ReadOnly', reason: null, expires_at: null,
  requested_by_email: 'req@x.test', approved_by_email: null, approved_at: null, activated_at: null, revoked_at: null, error: null, created_at: '2026-11-01T00:00:00Z', ...o,
})
const connectors: any[] = [{ id: 'aws', label: 'AWS', configured: false, missing: ['X'], targets: [{ id: 'ReadOnly', label: 'Read only' }], setup: [], grants: '' }]
const mk = (canApprove: boolean): any => ({
  canApprove,
  connectors,
  grants: [grant({ id: 'g1', state: 'requested' }), grant({ id: 'g2', state: 'revoked', target: 'Old' })],
})

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'PATCH' ? { ok: false, status: 409, json: async () => ({ error: 'The aws connector is not configured.' }) } : { ok: true, json: async () => mk(true) },
  )
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('AccessGrantsClient', () => {
  it('lists open grants and shows all on demand', () => {
    render(<AccessGrantsClient initial={mk(true)} />)
    expect(screen.getByText('ReadOnly')).toBeInTheDocument()
    expect(screen.queryByText('Old')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByText('Old')).toBeInTheDocument()
  })

  it('shows approve and reject only when the member can approve', () => {
    const { unmount } = render(<AccessGrantsClient initial={mk(false)} />)
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeInTheDocument()
    unmount()
    render(<AccessGrantsClient initial={mk(true)} />)
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument()
  })

  it('shows the 409 error text on approve', async () => {
    render(<AccessGrantsClient initial={mk(true)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText('The aws connector is not configured.')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/controller/team/grants/g1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ action: 'approve' }) }))
  })

  it('flags unconfigured connectors in the request form', async () => {
    render(<AccessGrantsClient initial={mk(true)} />)
    fireEvent.click(screen.getByRole('button', { name: /Request access/ }))
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
    expect(screen.getByRole('dialog')).toHaveTextContent('Not configured')
  })
})
