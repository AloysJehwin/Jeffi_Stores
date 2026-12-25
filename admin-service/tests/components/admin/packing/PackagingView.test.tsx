import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
const scopes = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scopes.canWrite, useHasScope: () => scopes.canWrite }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import PackagingView from '@admin/app/(admin)/admin/orders/packing/PackagingView'

const mk = (over: Record<string, unknown>) => ({ id: 'b1', name: 'Drill box', kind: 'box', code: 'drill_box', barcode: null, lengthCm: 40, breadthCm: 30, heightCm: 15, tareGrams: 200, maxWeightGrams: 9000, cost: 22, isActive: true, sortOrder: 0, productCount: 3, ...over })
let boxes: any[] = []
let calls: { url: string; method: string; body?: any }[] = []

beforeEach(() => {
  region = undefined
  scopes.canWrite = true
  calls = []
  boxes = [mk({}), mk({ id: 'b2', name: 'Poly S', kind: 'poly', code: 'flat_poly_s', productCount: 0, isActive: false })]
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ url, method, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined })
    if (method === 'DELETE') return new Response(JSON.stringify({ result: 'deleted' }))
    if (method !== 'GET') return new Response(JSON.stringify({ box: boxes[0] }))
    return new Response(JSON.stringify({ boxes }))
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('PackagingView', () => {
  it('lists packages with size, code and how many products use them', async () => {
    render(<PackagingView />)
    expect(await screen.findByText('Drill box')).toBeTruthy()
    expect(screen.getAllByText('40 x 30 x 15 cm')).toHaveLength(2)
    expect(screen.getByText('drill_box')).toBeTruthy()
    expect(screen.getByText('Used by 3 products')).toBeTruthy()
  })

  it("shows a package's cost in the store's own money", async () => {
    boxes = [mk({ cost: 0.8 })]
    render(<PackagingView />)
    expect(await screen.findByText('Rs 0.8')).toBeTruthy()
    cleanup()
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false }
    render(<PackagingView />)
    expect(await screen.findByText('€0.80')).toBeTruthy()
  })

  it('filters by kind chip and by search', async () => {
    render(<PackagingView />)
    await screen.findByText('Drill box')
    fireEvent.click(screen.getByRole('button', { name: /Poly cover/ }))
    expect(screen.queryByText('Drill box')).toBeNull()
    expect(screen.getByText('Poly S')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^All/ }))
    fireEvent.change(screen.getByLabelText('Search name, code or barcode'), { target: { value: 'drill' } })
    expect(screen.queryByText('Poly S')).toBeNull()
  })

  it('switches a package off', async () => {
    render(<PackagingView />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Drill box is in use' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ isActive: false }))
    expect(calls.find(c => c.method === 'PATCH')?.url).toContain('/boxes/b1')
  })

  it('edits a package in the dialog', async () => {
    render(<PackagingView />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Drill box' }))
    fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'Drill case' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toMatchObject({ name: 'Drill case', kind: 'box', code: 'drill_box', lengthCm: 40 }))
  })

  it('hides every write action without packing write', async () => {
    scopes.canWrite = false
    render(<PackagingView />)
    await screen.findByText('Drill box')
    expect(screen.queryByRole('button', { name: 'Edit Drill box' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete Drill box' })).toBeNull()
  })
})
