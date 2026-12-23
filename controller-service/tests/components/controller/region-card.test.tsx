import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
const confirm = vi.hoisted(() => vi.fn())
const scopes = vi.hoisted(() => ({ write: true }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scopes.write }))

import RegionCard from '@controller/components/admin/ecom/tabs/RegionCard'

const DE = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
type Call = { url: string; init?: RequestInit }
let calls: Call[]

const stubFetch = (status: unknown, put: { ok: boolean; body: unknown } = { ok: true, body: { ok: true, region: DE, provisioned: true } }) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (init?.method === 'PUT') return { ok: put.ok, json: async () => put.body }
      return status === null ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => status }
    })
  )
}
const puts = () => calls.filter(c => c.init?.method === 'PUT').map(c => JSON.parse(c.init!.body as string))

beforeEach(() => {
  vi.clearAllMocks()
  calls = []
  scopes.write = true
  confirm.mockResolvedValue(true)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('RegionCard', () => {
  it('shows the store region with its lock', async () => {
    stubFetch({ region: DE, provisioned: true, flagship: false, lockedBy: ['orders'] })
    render(<RegionCard tenantId="t1" />)
    expect(await screen.findByText('Europe/Berlin')).toBeTruthy()
    expect(screen.getByText('Currency locked')).toBeTruthy()
    expect(screen.getByText('No tax')).toBeTruthy()
    expect(calls[0].url).toBe('/api/admin/ecom/t1/region')
  })

  it('resyncs the store after confirming', async () => {
    stubFetch({ region: DE, provisioned: true, flagship: false, lockedBy: [] })
    render(<RegionCard tenantId="t1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Resync' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Region written to the store'))
    expect(puts()).toEqual([{ action: 'resync' }])
  })

  it('saves a changed financial year and closes the form', async () => {
    stubFetch({ region: DE, provisioned: true, flagship: false, lockedBy: [] }, { ok: true, body: { ok: true, region: { ...DE, fyStartMonth: 3 }, provisioned: true } })
    render(<RegionCard tenantId="t1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit region' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Financial year starts' }))
    fireEvent.click(await screen.findByRole('option', { name: 'March' }))
    fireEvent.submit(screen.getByRole('button', { name: 'Save region' }).closest('form')!)
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Region saved'))
    expect(puts()).toEqual([{ region: { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', fyStartMonth: 3 } }])
    expect(screen.queryByRole('button', { name: 'Save region' })).toBeNull()
  })

  it('names the tables when the server refuses a locked change', async () => {
    stubFetch({ region: DE, provisioned: true, flagship: false, lockedBy: [] }, { ok: false, body: { error: 'Not allowed', code: 'locked', tables: ['orders', 'payments'] } })
    render(<RegionCard tenantId="t1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit region' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Financial year starts' }))
    fireEvent.click(await screen.findByRole('option', { name: 'April' }))
    fireEvent.submit(screen.getByRole('button', { name: 'Save region' }).closest('form')!)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('orders, payments')))
  })

  it('keeps edits off without the write scope', async () => {
    scopes.write = false
    stubFetch({ region: DE, provisioned: true, flagship: false, lockedBy: [] })
    render(<RegionCard tenantId="t1" />)
    expect((await screen.findByRole('button', { name: 'Edit region' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Resync' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('offers a retry when the region cannot be read', async () => {
    stubFetch(null)
    render(<RegionCard tenantId="t1" />)
    expect(await screen.findByText("The region couldn't be loaded.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(calls.length).toBe(2))
  })
})
