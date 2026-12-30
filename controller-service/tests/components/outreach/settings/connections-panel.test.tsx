import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">-</option>
      {options.filter(o => o.value !== '').map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
let canWrite = true

const calls: { url: string; method: string; body?: any }[] = []
let connections: any[] = []
let deleteStatus = 200

const acme = {
  id: 'c1',
  name: 'Acme API',
  kind: 'oauth2_client_credentials',
  secretNames: ['ACME_ID', 'ACME_SECRET'],
  secrets: [
    { name: 'ACME_ID', slot: 'client id', set: true },
    { name: 'ACME_SECRET', slot: 'client secret', set: false },
  ],
  settings: { tokenUrl: 'https://auth.example.com/token', baseUrl: 'https://api.example.com' },
}

beforeEach(() => {
  calls.length = 0
  canWrite = true
  deleteStatus = 200
  connections = [acme]
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(init.body as string) : undefined
      calls.push({ url, method, body })
      let data: any = {}
      let ok = true
      if (url.endsWith('/secrets')) data = { secrets: ['ACME_ID'] }
      else if (url.endsWith('/connections') && method === 'GET') data = { connections }
      else if (url.endsWith('/connections') && method === 'POST') data = { connection: { ...acme, id: 'c2', name: body.name } }
      else if (url.endsWith('/test')) data = { ok: true, status: 200, ms: 31, bodyExcerpt: '{"me":"[redacted]"}' }
      else if (url.endsWith('/connections/c1') && method === 'GET') data = { connection: acme, usedBy: [{ id: 'w1', name: 'Order sync', status: 'active', draft: true, published: true }] }
      else if (url.endsWith('/connections/c1') && method === 'DELETE') {
        ok = deleteStatus === 200
        data = ok ? { ok: true } : { error: 'Used by active workflows: Order sync' }
      }
      return { ok, json: async () => data } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

import ConnectionsPanel from '@controller/components/outreach/settings/ConnectionsPanel'

describe('ConnectionsPanel', () => {
  it('lists connections with set and missing per secret name and no input for a value', async () => {
    const { container } = render(<ConnectionsPanel />)
    expect(await screen.findByText('Acme API')).toBeTruthy()
    expect(screen.getByText('ACME_ID')).toBeTruthy()
    expect(screen.getByText('set')).toBeTruthy()
    expect(screen.getByText('missing')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'New connection' }))
    expect(container.querySelector('input[type="password"]')).toBeNull()
    expect(screen.getByLabelText(/Token: secret name/)).toBeTruthy()
  })

  it('creates a connection from secret names and settings only', async () => {
    render(<ConnectionsPanel />)
    await screen.findByText('Acme API')
    fireEvent.click(screen.getByRole('button', { name: 'New connection' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Partner' } })
    fireEvent.change(screen.getByLabelText('Auth'), { target: { value: 'oauth2_client_credentials' } })
    fireEvent.change(screen.getByLabelText(/Client id: secret name/), { target: { value: 'partner_id' } })
    fireEvent.change(screen.getByLabelText(/Client secret: secret name/), { target: { value: 'PARTNER_SECRET' } })
    const save = screen.getByRole('button', { name: 'Save connection' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Token URL/), { target: { value: 'https://auth.example.com/token' } })
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => expect(calls.some(c => c.method === 'POST' && c.url.endsWith('/connections'))).toBe(true))
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({
      name: 'Partner',
      kind: 'oauth2_client_credentials',
      secretNames: ['PARTNER_ID', 'PARTNER_SECRET'],
      settings: { tokenUrl: 'https://auth.example.com/token' },
    })
  })

  it('offers the secret names the platform has while a name is typed', async () => {
    render(<ConnectionsPanel />)
    await screen.findByText('Acme API')
    fireEvent.click(screen.getByRole('button', { name: 'New connection' }))
    const name = screen.getByRole('combobox', { name: 'Token: secret name' }) as HTMLInputElement
    fireEvent.change(name, { target: { value: 'acme' } })
    expect(name.value).toBe('ACME')
    fireEvent.click(screen.getByRole('option', { name: 'ACME_ID' }))
    expect(name.value).toBe('ACME_ID')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('tests a connection and shows the redacted result', async () => {
    render(<ConnectionsPanel />)
    fireEvent.click(await screen.findByRole('button', { name: 'Test Acme API' }))
    fireEvent.change(screen.getByLabelText('Test URL'), { target: { value: 'https://api.example.com/me' } })
    fireEvent.click(screen.getByRole('button', { name: 'Run test' }))
    expect(await screen.findByText(/Worked: HTTP 200 in 31 ms/)).toBeTruthy()
    expect(screen.getByText('{"me":"[redacted]"}')).toBeTruthy()
    expect(calls.find(c => c.url.endsWith('/test'))!.body).toEqual({ url: 'https://api.example.com/me' })
  })

  it('shows which workflows use a connection', async () => {
    render(<ConnectionsPanel />)
    fireEvent.click(await screen.findByRole('button', { name: 'Used by…' }))
    expect(await screen.findByText('Used by Order sync')).toBeTruthy()
  })

  it('deletes a connection, and keeps it when the server refuses', async () => {
    render(<ConnectionsPanel />)
    deleteStatus = 409
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Acme API' }))
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true))
    expect(screen.getByText('Acme API')).toBeTruthy()
    deleteStatus = 200
    connections = []
    fireEvent.click(screen.getByRole('button', { name: 'Delete Acme API' }))
    expect(await screen.findByText('No connections yet.')).toBeTruthy()
  })

  it('offers no edit controls without write access', async () => {
    canWrite = false
    render(<ConnectionsPanel />)
    await screen.findByText('Acme API')
    expect(screen.queryByRole('button', { name: 'New connection' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit Acme API' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete Acme API' })).toBeNull()
  })
})
