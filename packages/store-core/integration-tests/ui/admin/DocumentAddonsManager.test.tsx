import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const confirm = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))

import DocumentAddonsManager from '@/components/admin/line-items/DocumentAddonsManager'
import type { DocumentAddon } from '@/lib/documents/addons-shared'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
beforeEach(() => {
  region = undefined
})

const saved: DocumentAddon = {
  id: 'a1',
  name: 'Delivery',
  description: null,
  sac_code: '996812',
  gst_rate: 18,
  tax_mode: 'own',
  price: 200,
  price_includes_gst: true,
  unit: 'NOS',
  is_active: true,
  sort_order: 0,
}

let calls: { url: string; init?: RequestInit }[]
const stub = (addons: DocumentAddon[], reply?: (url: string, init?: RequestInit) => any) => {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (init?.method) return reply?.(url, init) ?? { ok: true, status: 200, json: async () => ({ ok: true }) }
      return { ok: true, status: 200, json: async () => ({ addons }) }
    })
  )
}

beforeEach(() => confirm.mockReset())

describe('DocumentAddonsManager', () => {
  it('loads and shows a card per add-on', async () => {
    stub([saved])
    render(<DocumentAddonsManager />)
    expect(await screen.findByDisplayValue('Delivery')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true)
  })

  it('adds a card, picks a SAC and POSTs the body', async () => {
    stub([], (_u, init) => ({ ok: true, status: 201, json: async () => ({ addon: { ...JSON.parse(String(init!.body)), id: 'n1' } }) }))
    render(<DocumentAddonsManager />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add add-on' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Packing' } })
    fireEvent.focus(screen.getByLabelText('SAC code'))
    fireEvent.click(screen.getAllByRole('option')[0].querySelector('button')!)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'POST')).toBe(true))
    const post = calls.find(c => c.init?.method === 'POST')!
    expect(post.url).toBe('/api/admin/invoices/addons')
    expect(JSON.parse(String(post.init!.body))).toMatchObject({ name: 'Packing', sac_code: '998540', gst_rate: 18, tax_mode: 'items' })
  })

  it('shows a validation error without calling the API', async () => {
    stub([])
    render(<DocumentAddonsManager />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add add-on' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Enter a name.')).toBeTruthy()
    expect(calls.every(c => !c.init?.method)).toBe(true)
  })

  it('confirms before deleting', async () => {
    stub([saved])
    confirm.mockResolvedValue(true)
    render(<DocumentAddonsManager />)
    await screen.findByDisplayValue('Delivery')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'DELETE')).toBe(true))
    expect(calls.find(c => c.init?.method === 'DELETE')!.url).toBe('/api/admin/invoices/addons/a1')
    await waitFor(() => expect(screen.queryByDisplayValue('Delivery')).toBeNull())
  })

  it('does not delete when declined', async () => {
    stub([saved])
    confirm.mockResolvedValue(false)
    render(<DocumentAddonsManager />)
    await screen.findByDisplayValue('Delivery')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(calls.some(c => c.init?.method === 'DELETE')).toBe(false)
  })

  it('is read-only without write access', async () => {
    stub([saved])
    render(<DocumentAddonsManager canWrite={false} />)
    const name = await screen.findByDisplayValue('Delivery')
    expect(name.hasAttribute('disabled')).toBe(true)
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add add-on' })).toBeNull()
  })

  it('abroad asks for a name and a price only, no tax fields', async () => {
    region = GERMANY
    stub([saved])
    render(<DocumentAddonsManager />)
    expect(await screen.findByDisplayValue('Delivery')).toBeTruthy()
    expect(screen.queryByLabelText('SAC code')).toBeNull()
    expect(screen.queryAllByText(/GST/)).toHaveLength(0)
  })
})
