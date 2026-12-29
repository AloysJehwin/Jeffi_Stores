import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { stubFetch } from './_setup'

vi.mock('@/components/admin/AdvancedFilterPanel', () => ({
  default: (p: any) =>
    p.mode === 'content' && p.forceExpanded ? (
      <button type="button" onClick={() => p.onQueryChange('status=shipped')}>
        Apply status filter
      </button>
    ) : null,
}))

beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

import RecordBrowser from '@/components/team-hub/RecordBrowser'
import { AdminScopesProvider } from '@/contexts/AdminScopesContext'

const base = '/api/admin/team-hub'
const card = (kind: string, n: number, extra: object = {}) => ({ kind, id: `${kind}-${n}`, access: 'ok', title: `${kind} ${n}`, subtitle: null, ...extra })

function setup(props: Partial<React.ComponentProps<typeof RecordBrowser>> = {}, scopes = ['orders:read', 'products:read']) {
  const onShare = vi.fn()
  const onClose = vi.fn()
  render(
    <AdminScopesProvider role="staff" scopes={scopes}>
      <RecordBrowser open apiBase={base} limit={10} attached={[]} onShare={onShare} onClose={onClose} {...props} />
    </AdminScopesProvider>
  )
  return { onShare, onClose }
}

const page = (rows: unknown[], extra: object = {}) => ({ rows, hasMore: false, count: rows.length, capped: false, ...extra })

describe('RecordBrowser', () => {
  it('lists tabs only for readable kinds', () => {
    stubFetch([])
    setup()
    for (const n of ['All', 'Orders', 'Shipments', 'Products']) expect(screen.getByRole('button', { name: n })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Customers' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Invoices' })).toBeNull()
  })

  it('sends the search box as the list param and the panel change as filters', async () => {
    const calls = stubFetch([['GET /api/admin/team-hub/records/browse', page([card('order', 1)])]])
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Orders' }))
    await screen.findByRole('checkbox', { name: 'Select order 1' })
    expect(calls.at(-1)!.url).toContain('records/browse?kind=order&page=1&filters=')
    fireEvent.change(screen.getByLabelText('Search orders'), { target: { value: '1042' } })
    await waitFor(() => expect(decodeURIComponent(calls.at(-1)!.url)).toMatch(/filters=search=1042$/))
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply status filter' }))
    await waitFor(() => expect(decodeURIComponent(calls.at(-1)!.url)).toContain('filters=status=shipped'))
  })

  it('loads the product fields from the derived filters base', async () => {
    const calls = stubFetch([['GET /api/admin/filters/products/fields', { fields: [] }], ['GET /api/admin/team-hub/records/browse', page([])]])
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Products' }))
    await waitFor(() => expect(calls.some(c => c.url === '/api/admin/filters/products/fields')).toBe(true))
  })

  it('keeps picks across tabs and shares them together', async () => {
    stubFetch([
      ['kind=order', page([card('order', 1)])],
      ['kind=product', page([card('product', 1, { price: 50 })])],
    ])
    const { onShare, onClose } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Orders' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select order 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Products' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select product 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Share 2' }))
    expect(onShare).toHaveBeenCalledWith([
      { kind: 'order', id: 'order-1', title: 'order 1' },
      { kind: 'product', id: 'product-1', title: 'product 1' },
    ])
    expect(onClose).toHaveBeenCalled()
  })

  it("says From where a product's options cost differently", async () => {
    stubFetch([['kind=product', page([card('product', 1, { price: 50, from: true }), card('product', 2, { price: 70 })])]])
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Products' }))
    expect(await screen.findByText('From ₹50')).toBeTruthy()
    expect(screen.getByText('₹70')).toBeTruthy()
  })

  it('disables further rows at the limit and shows attached rows as added', async () => {
    stubFetch([['kind=order', page([card('order', 1), card('order', 2), card('order', 3)])]])
    setup({ limit: 1, attached: [{ kind: 'order', id: 'order-3' }] })
    fireEvent.click(screen.getByRole('button', { name: 'Orders' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select order 1' }))
    expect((screen.getByRole('checkbox', { name: 'Select order 2' }) as HTMLInputElement).disabled).toBe(true)
    const added = screen.getByRole('checkbox', { name: 'Select order 3' }) as HTMLInputElement
    expect(added.checked).toBe(true)
    expect(added.disabled).toBe(true)
    expect(screen.getByText('Added')).toBeTruthy()
    expect(screen.getByText(/most records/)).toBeTruthy()
  })

  it('loads page 2 on Load more and keeps page 1 count', async () => {
    const calls = stubFetch([
      ['page=2', page([card('order', 2)], { count: 5 })],
      ['page=1', page([card('order', 1)], { hasMore: true, count: 500, capped: true })],
    ])
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Orders' }))
    await screen.findByRole('checkbox', { name: 'Select order 1' })
    expect(screen.getByText('500+ orders')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByRole('checkbox', { name: 'Select order 2' })
    expect(calls.at(-1)!.url).toContain('page=2')
    expect(screen.getByText('500+ orders')).toBeTruthy()
  })

  it('shows an error with Retry', async () => {
    let fail = true
    vi.stubGlobal('fetch', vi.fn(async () => (fail ? new Response('{}', { status: 500 }) : new Response(JSON.stringify(page([card('order', 1)])), { status: 200 }))))
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Orders' }))
    await screen.findByText('Could not load orders')
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('checkbox', { name: 'Select order 1' })).toBeTruthy()
  })
})
