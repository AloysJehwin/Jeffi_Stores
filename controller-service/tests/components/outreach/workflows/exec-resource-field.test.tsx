import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import ResourceField from '@controller/components/outreach/executions/ResourceField'
import InputsGrid from '@controller/components/outreach/executions/InputsGrid'

const LOOKUP = '/api/admin/ecom/outreach/executions/lookup'
const calls: string[] = []
let routes: Record<string, () => { status?: number; body: unknown }> = {}

const STORE = { id: 's1', slug: 'halo', name: 'Halo Audio', status: 'active', ownerEmail: 'a@halo.in' }
const OWNERS = [
  { id: 'o1', name: 'Asha', email: 'asha@halo.in', phoneLast4: '1234', phoneVerified: true },
  { id: 'o2', name: null, email: 'bo@halo.in', phoneLast4: null, phoneVerified: false },
]

beforeEach(() => {
  calls.length = 0
  routes = {}
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url)
      const key = Object.keys(routes).find(k => url.includes(k))
      const r = key ? routes[key]() : { status: 404, body: { error: 'no route' } }
      return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, json: async () => r.body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Field({ kind, tenant, initial = '' }: { kind: 'store' | 'owner'; tenant?: string; initial?: string }) {
  const [v, setV] = useState(initial)
  return (
    <>
      <ResourceField kind={kind} label="Store" ariaLabel="Store row 1" value={v} onChange={setV} tenant={tenant} />
      <output data-testid="val">{v}</output>
    </>
  )
}
const val = () => screen.getByTestId('val').textContent

describe('ResourceField store', () => {
  it('searches the lookup, picks a store by id, shows Name · slug and clears', async () => {
    routes['kind=store'] = () => ({ body: { stores: [STORE] } })
    render(<Field kind="store" />)
    const box = screen.getByRole('combobox', { name: 'Store row 1' })
    fireEvent.focus(box)
    await screen.findByRole('option', { name: /Halo Audio/ })
    fireEvent.change(box, { target: { value: 'hal' } })
    await waitFor(() => expect(calls.some(u => u.includes('kind=store&q=hal'))).toBe(true))
    fireEvent.click((await screen.findByRole('option', { name: /Halo Audio/ })).querySelector('button')!)
    expect(val()).toBe('s1')
    expect((screen.getByRole('combobox', { name: 'Store row 1' }) as HTMLInputElement).value).toBe('Halo Audio · halo')
    fireEvent.click(screen.getByRole('button', { name: 'Clear Store row 1' }))
    expect(val()).toBe('')
  })

  it('switches to By ID and types the raw text; a prefilled value starts in By ID', () => {
    const { unmount } = render(<Field kind="store" />)
    fireEvent.change(screen.getByLabelText('Store row 1 mode'), { target: { value: 'id' } })
    fireEvent.change(screen.getByLabelText('Store row 1'), { target: { value: 'halo' } })
    expect(val()).toBe('halo')
    unmount()
    render(<Field kind="store" initial="csv-store" />)
    expect((screen.getByLabelText('Store row 1 mode') as HTMLSelectElement).value).toBe('id')
    expect((screen.getByLabelText('Store row 1') as HTMLInputElement).value).toBe('csv-store')
  })
})

describe('ResourceField owner', () => {
  it('is disabled until the store is picked', () => {
    render(<Field kind="owner" />)
    const box = screen.getByRole('combobox', { name: 'Store row 1' }) as HTMLInputElement
    expect(box.disabled).toBe(true)
    expect(box.placeholder).toBe('Pick the store first')
  })

  it('lists the store owners, disables the unverified one and picks the email', async () => {
    routes['kind=owner'] = () => ({ body: { store: { id: 's1', slug: 'halo', name: 'Halo Audio' }, owners: OWNERS } })
    render(<Field kind="owner" tenant="s1" />)
    const box = screen.getByRole('combobox', { name: 'Store row 1' }) as HTMLInputElement
    expect(box.placeholder).toBe('Default: first owner')
    fireEvent.focus(box)
    await screen.findByText('••••1234')
    expect(calls.some(u => u.includes('kind=owner&tenant=s1'))).toBe(true)
    expect(screen.getByText('No verified phone')).toBeTruthy()
    expect((screen.getByRole('option', { name: /bo@halo.in/ }).querySelector('button') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('option', { name: /asha@halo.in/ }).querySelector('button')!)
    expect(val()).toBe('asha@halo.in')
  })

  it('shows the 404 error under the field', async () => {
    routes['kind=owner'] = () => ({ status: 404, body: { error: 'Store not found' } })
    render(<Field kind="owner" tenant="nope" />)
    fireEvent.focus(screen.getByRole('combobox', { name: 'Store row 1' }))
    expect(await screen.findByText('Store not found')).toBeTruthy()
  })
})

describe('InputsGrid tenant and owner', () => {
  it('clears the owner when the row store changes', () => {
    const fields = [
      { path: 'tenant', label: 'Store', required: true, source: 'contact' },
      { path: 'owner', label: 'Owner', required: false, source: 'contact' },
    ]
    function Harness() {
      const [rows, setRows] = useState<Record<string, string>[]>([{ tenant: 'a', owner: 'x@y.in' }])
      return (
        <>
          <InputsGrid fields={fields} rows={rows} onChange={setRows} />
          <output data-testid="rows">{JSON.stringify(rows)}</output>
        </>
      )
    }
    render(<Harness />)
    fireEvent.change(screen.getByLabelText('Store row 1'), { target: { value: 'b' } })
    expect(JSON.parse(screen.getByTestId('rows').textContent!)).toEqual([{ tenant: 'b', owner: '' }])
  })
})
