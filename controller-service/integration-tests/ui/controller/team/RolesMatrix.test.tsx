import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

import RolesMatrix from '@controller/app/(controller)/controller/team/RolesMatrix'
import { CONTROLLER_ROLES, ROLE_LABELS, ROLE_SCOPES, lockedScopes, type ControllerScope } from '@/lib/controller-auth/roles'
import type { RolesOverview } from '@controller/lib/team-access/roles'

const overview = (canEdit: boolean, over: Partial<Record<string, ControllerScope[]>> = {}): RolesOverview => ({
  canEdit,
  roles: CONTROLLER_ROLES.map(role => ({
    role,
    label: ROLE_LABELS[role],
    description: `${role} description`,
    rank: 0,
    scopes: over[role] ?? [...ROLE_SCOPES[role]],
    builtIn: [...ROLE_SCOPES[role]],
    edited: !!over[role],
    locked: [...lockedScopes(role)],
    updatedAt: over[role] ? '2026-11-30T10:00:00.000Z' : null,
    updatedBy: over[role] ? 'admin@jeffistores.in' : null,
    members: role === 'developer' ? 2 : 1,
  })),
})

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  refresh.mockClear()
  fetchMock = vi.fn(async () => ({ ok: true, json: async () => overview(true, { developer: ['overview:read', 'billing:read', 'billing:write'] }) }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const head = (role: string) => within(screen.getByTestId(`role-${role}`))
const pick = (area: string, role: string, label: string) => fireEvent.click(within(screen.getByTestId(`cell-${area}-${role}`)).getByRole('button', { name: label }))

describe('RolesMatrix', () => {
  it('shows each role’s access, read-only for non-administrators', () => {
    render(<RolesMatrix initial={overview(false)} />)
    expect(screen.getByTestId('cell-team-administrator')).toHaveTextContent('Read & write')
    expect(screen.getByTestId('cell-team-viewer')).toHaveTextContent('—')
    expect(screen.getByTestId('cell-overview-viewer')).toHaveTextContent('Read')
    expect(screen.getByTestId('cell-approve-administrator')).toHaveTextContent('Yes')
    expect(screen.getByTestId('cell-approve-manager')).toHaveTextContent('—')
    expect(screen.getByText(/Only administrators can edit roles/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull()
  })

  it('marks edited roles with who changed them', () => {
    render(<RolesMatrix initial={overview(false, { viewer: ['overview:read'] })} />)
    expect(head('viewer').getByText('Edited')).toBeInTheDocument()
    expect(head('viewer').getByText(/edited 30 Nov 2026 by admin@jeffistores.in/)).toBeInTheDocument()
    expect(screen.getByTestId('cell-billing-viewer')).toHaveTextContent('—')
  })

  it('lets an administrator edit a role in place and saves it', async () => {
    render(<RolesMatrix initial={overview(true)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Developer role' }))
    // One role at a time.
    expect(screen.getByRole('button', { name: 'Edit Manager role' })).toBeDisabled()
    const save = head('developer').getByRole('button', { name: 'Save Developer role' })
    expect(save).toBeDisabled()
    pick('billing', 'developer', 'Write')
    pick('infrastructure', 'developer', '—')
    expect(head('developer').getByText('3 unsaved changes')).toBeInTheDocument()
    fireEvent.click(save)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/controller/team/roles/developer')
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(String(init.body))).toEqual({ scopes: ['overview:read', 'tenants:read', 'billing:read', 'billing:write', 'devcreds:read', 'devcreds:write', 'collab:read', 'collab:write'] })
    await waitFor(() => expect(screen.getByTestId('cell-billing-developer')).toHaveTextContent('Read & write'))
    expect(head('developer').getByText('Edited')).toBeInTheDocument()
    expect(refresh).toHaveBeenCalled()
  })

  it('keeps Team & access locked on the administrator role and toggles approving', async () => {
    render(<RolesMatrix initial={overview(true)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Administrator role' }))
    expect(within(screen.getByTestId('cell-team-administrator')).queryByRole('button')).toBeNull()
    expect(screen.getByTestId('cell-team-administrator')).toHaveTextContent('Read & write')
    pick('approve', 'administrator', 'No')
    fireEvent.click(head('administrator').getByRole('button', { name: 'Save Administrator role' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
    expect(body.scopes).toContain('team:write')
    expect(body.scopes).not.toContain('access:approve')
  })

  it('sends null when the draft matches the built-in set, and cancel drops the draft', async () => {
    render(<RolesMatrix initial={overview(true, { viewer: ['overview:read'] })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Viewer role' }))
    pick('billing', 'viewer', 'Read')
    fireEvent.click(head('viewer').getByRole('button', { name: 'Cancel' }))
    expect(screen.getByTestId('cell-billing-viewer')).toHaveTextContent('—')
    fireEvent.click(screen.getByRole('button', { name: 'Edit Viewer role' }))
    fireEvent.click(head('viewer').getByRole('button', { name: 'Use the built-in scopes' }))
    fireEvent.click(head('viewer').getByRole('button', { name: 'Save Viewer role' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toEqual({ scopes: null })
  })

  it('keeps editing when the save is refused', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Only an administrator can edit roles.' }) })
    render(<RolesMatrix initial={overview(true)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Support role' }))
    pick('audit', 'support', 'Read')
    fireEvent.click(head('support').getByRole('button', { name: 'Save Support role' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(head('support').getByRole('button', { name: 'Save Support role' })).toBeInTheDocument()
    expect(refresh).not.toHaveBeenCalled()
  })
})
