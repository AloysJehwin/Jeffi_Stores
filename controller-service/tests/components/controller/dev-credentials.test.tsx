import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import DevCredentialsClient, { type DevCredentialsData } from '@controller/app/(controller)/controller/team/dev-credentials/DevCredentialsClient'
import ApproveClient from '@controller/app/(controller)/controller/cli/approve/ApproveClient'

const entry = (name: string, origin: 'platform' | 'added') => ({ name, origin, roles: ['administrator', 'developer'] as any, updatedBy: null, updatedAt: null, lastUsedBy: null, lastUsedAt: null, lastMachine: null })
const data = (over: Partial<DevCredentialsData> = {}): DevCredentialsData => ({
  enabled: true,
  keyVault: true,
  canWrite: true,
  canManage: false,
  role: 'developer',
  sets: [{ set: 'app', label: 'Apps', error: null, credentials: [entry('PLATFORM_KEY', 'platform'), entry('ADDED_KEY', 'added')] }],
  devices: [],
  ...over,
})
const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('DevCredentialsClient', () => {
  it('lets a developer change what they added, not platform values', () => {
    render(<DevCredentialsClient userId="u1" initial={data()} />)
    expect(screen.getByText('PLATFORM_KEY')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Replace value of ADDED_KEY' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Replace value of PLATFORM_KEY' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete PLATFORM_KEY' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Who gets ADDED_KEY' })).toBeNull()
  })

  it('takes a value in a masked field', () => {
    render(<DevCredentialsClient userId="u1" initial={data()} />)
    fireEvent.click(screen.getByRole('button', { name: /Add credential/ }))
    expect((document.getElementById('dev-cred-value') as HTMLInputElement).type).toBe('password')
  })

  it('says when the broker is off', () => {
    render(<DevCredentialsClient userId="u1" initial={data({ enabled: false, sets: [] })} />)
    expect(screen.getByRole('status').textContent).toContain('switched off')
    expect(screen.queryByRole('button', { name: /Add credential/ })).toBeNull()
  })
})

describe('ApproveClient', () => {
  const waiting = { code: 'BCDF-GHJK', machine: 'laptop', os: 'Darwin', ip: '203.0.113.9', differentNetwork: true, sets: [{ set: 'app', names: ['A_KEY'] }] }
  const reply = (body: unknown) => ({ ok: true, json: async () => body })

  it('shows the machine and names, and needs a tick for another network', async () => {
    fetchMock.mockResolvedValueOnce(reply(waiting)).mockResolvedValueOnce(reply({ approved: true, machine: 'laptop' }))
    render(<ApproveClient />)
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'bcdf-ghjk' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(screen.getByText('laptop')).toBeTruthy())
    const approve = screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement
    expect(approve.disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(approve)
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Approved'))
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ code: 'BCDF-GHJK', approve: true, confirmNetwork: true })
  })
})
