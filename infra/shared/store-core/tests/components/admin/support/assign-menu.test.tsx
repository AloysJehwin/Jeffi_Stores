import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import AssignMenu from '@/components/admin/support/AssignMenu'
import type { SupportSession } from '@/lib/support/types'

const session = { id: 's-1', assignedAdminId: null, adminName: null } as unknown as SupportSession
const fetchMock = vi.fn()
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('AssignMenu', () => {
  it('lists Unassigned, Me and the other agents, and posts the chosen adminId', async () => {
    fetchMock.mockImplementation((url: string) => (url.endsWith('/agents') ? json({ agents: [{ id: 'a-1', name: 'Me Self' }, { id: 'a-2', name: 'Priya' }] }) : json({ session: { ...session, assignedAdminId: 'a-2', adminName: 'Priya' } })))
    vi.stubGlobal('fetch', fetchMock)
    const onAssigned = vi.fn()
    render(<AssignMenu session={session} me="a-1" canWrite onAssigned={onAssigned} />)
    expect(screen.getByText('Unassigned')).toBeTruthy()
    fireEvent.click(screen.getByTitle('Assign this chat'))
    expect(await screen.findByText('Priya')).toBeTruthy()
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['Unassigned', 'Me', 'Priya'])
    fireEvent.click(screen.getByText('Priya'))
    await waitFor(() => expect(onAssigned).toHaveBeenCalled())
    const call = fetchMock.mock.calls.find(c => String(c[0]).endsWith('/assign'))!
    expect(call[0]).toBe('/api/admin/support/sessions/s-1/assign')
    expect(JSON.parse(call[1].body)).toEqual({ adminId: 'a-2' })
  })

  it('as a row of a phone\'s "…" menu it is named for what it does', () => {
    vi.stubGlobal('fetch', fetchMock)
    render(<AssignMenu session={{ ...session, assignedAdminId: 'a-2', adminName: 'Priya' } as SupportSession} me="a-1" canWrite onAssigned={vi.fn()} inMenu />)
    expect(screen.getByTitle('Assign this chat').textContent).toBe('Assign this chat')
    expect(screen.queryByText('Priya')).toBeNull()
  })

  it('disables the button without write access', () => {
    vi.stubGlobal('fetch', fetchMock)
    render(<AssignMenu session={session} me={null} canWrite={false} onAssigned={vi.fn()} />)
    expect((screen.getByTitle('Assign this chat') as HTMLButtonElement).disabled).toBe(true)
  })
})
