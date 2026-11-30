import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, waitFor, screen, fireEvent } from '@testing-library/react'
import TenantSearch from '@controller/components/controller/support/TenantSearch'

const fetchMock = vi.fn<(...a: any[]) => any>()
const T = [
  { id: 't1', slug: 'asha', name: 'Asha Sarees', status: 'live', ownerEmail: 'asha@example.com' },
  { id: 't2', slug: 'bala', name: 'Bala Books', status: 'trial', ownerEmail: null },
]

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => new Response(JSON.stringify({ tenants: T })))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('TenantSearch', () => {
  it('lists recent stores on focus with slug, status and owner email', async () => {
    render(<TenantSearch onPick={() => {}} />)
    fireEvent.focus(screen.getByLabelText('Search stores'))
    expect(await screen.findByText('Asha Sarees')).toBeTruthy()
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/ecom/support/tenants?q=')
    expect(screen.getByText('asha')).toBeTruthy()
    expect(screen.getByText('trial')).toBeTruthy()
    expect(screen.getByText('asha@example.com')).toBeTruthy()
  })

  it('searches as you type, debounced', async () => {
    render(<TenantSearch onPick={() => {}} />)
    const input = screen.getByLabelText('Search stores')
    fireEvent.focus(input)
    await screen.findByText('Asha Sarees')
    fireEvent.change(input, { target: { value: 'bal' } })
    await waitFor(() => expect(fetchMock.mock.calls.some(c => String(c[0]).endsWith('?q=bal'))).toBe(true))
  })

  it('picks with the keyboard and closes on Escape', async () => {
    const onPick = vi.fn<(...a: any[]) => any>()
    render(<TenantSearch onPick={onPick} />)
    const input = screen.getByLabelText('Search stores')
    fireEvent.focus(input)
    await screen.findByText('Bala Books')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith(T[1])
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'a' } })
    await screen.findByRole('listbox')
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('picks with a click', async () => {
    const onPick = vi.fn<(...a: any[]) => any>()
    render(<TenantSearch onPick={onPick} />)
    fireEvent.focus(screen.getByLabelText('Search stores'))
    fireEvent.click(await screen.findByText('Asha Sarees'))
    expect(onPick).toHaveBeenCalledWith(T[0])
  })
})
