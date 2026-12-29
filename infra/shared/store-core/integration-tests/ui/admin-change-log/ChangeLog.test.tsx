import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/lib/client/agent-events', () => ({ useAgentChanges: () => {} }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import ChangeLog, { ChangeEntry } from '@/components/admin/change-log/ChangeLog'

const entry = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  at: '2026-03-02T10:00:00Z',
  actor: { kind: 'admin', name: 'Asha Rao' },
  summary: null,
  parts: [{ entityType: 'products', entityId: 'p1', action: 'update', changes: [{ field: 'selling_price', from: 100, to: 120 }] }],
  ...over,
})
const page = (items: unknown[], next: string | null = null) => ({ ok: true, json: async () => ({ items, next }) })

describe('ChangeEntry', () => {
  beforeEach(() => {
    region = undefined
  })

  it("names the columns the store's way abroad", () => {
    const changes = [
      { field: 'awb_number', from: null, to: '0034' },
      { field: 'mrp', from: 30, to: 35 },
      { field: 'unit_price_ex_gst', from: 20, to: 25 },
      { field: 'gst_number', from: null, to: 'DE123456789' },
    ]
    const text = () => {
      const { container, unmount } = render(<ul><ChangeEntry noun="order" item={entry('1', { parts: [{ entityType: 'orders', entityId: 'o1', action: 'update', changes }] }) as never} /></ul>)
      const shown = container.textContent
      unmount()
      return shown
    }
    expect(text()).toMatch(/AWB number:.*MRP:.*Unit price \(ex GST\):.*GSTIN:/)
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false }
    expect(text()).toMatch(/Tracking number:.*List price:.*Unit price:.*Tax ID:/)
  })

  it("writes the time of a change, and a time among its values, as the store's country does", () => {
    const item = entry('1', { at: '2026-03-02T16:00:00Z', parts: [{ entityType: 'orders', entityId: 'o1', action: 'update', changes: [{ field: 'paid_at', from: null, to: '2026-03-02T15:30:00Z' }] }] })
    const shown = () => {
      const { container, unmount } = render(<ul><ChangeEntry noun="order" item={item as never} /></ul>)
      const all = `${container.textContent} ${[...container.querySelectorAll('[title]')].map(e => e.getAttribute('title')).join(' ')}`.replace(/\s/g, ' ')
      unmount()
      return all
    }
    expect(shown()).toMatch(/2 Mar 2026, 9:00 pm.*2 Mar 2026, 9:30 pm/)
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false }
    expect(shown()).toMatch(/2 Mar 2026, 16:30.*2 Mar 2026, 17:00/)
  })

  it('shows actor, field changes and collapses long lists', () => {
    const changes = Array.from({ length: 8 }, (_, i) => ({ field: `field_${i}`, from: `a${i}`, to: `b${i}` }))
    render(<ul><ChangeEntry noun="product" item={entry('1', { parts: [{ entityType: 'products', entityId: 'p1', action: 'update', changes }] }) as never} /></ul>)
    expect(screen.getByText('Asha Rao')).toBeInTheDocument()
    expect(screen.getByText('+2 more')).toBeInTheDocument()
    fireEvent.click(screen.getByText('+2 more'))
    expect(screen.getByText('Show less')).toBeInTheDocument()
  })

  it('shows a headline for a creation and child rows', () => {
    render(
      <ul>
        <ChangeEntry
          noun="order"
          item={entry('2', {
            actor: { kind: 'source', name: 'Razorpay' },
            parts: [
              { entityType: 'orders', entityId: 'o1', action: 'create', changes: [] },
              { entityType: 'order_items', entityId: 'i1', action: 'create', child: { label: 'Item', name: 'Drill' }, changes: [] },
            ],
          }) as never}
        />
      </ul>
    )
    expect(screen.getByText('Razorpay')).toBeInTheDocument()
    expect(screen.getByText('“Drill”')).toBeInTheDocument()
  })
})

describe('ChangeLog', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    fetchMock = vi.fn<(...a: any[]) => any>()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('plain variant loads and lists entries, with an empty state', async () => {
    fetchMock.mockResolvedValue(page([entry('1')]))
    const { unmount } = render(<ChangeLog kind="product" id="p1" variant="plain" />)
    expect(screen.getByText('Loading changes…')).toBeInTheDocument()
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toContain('kind=product&id=p1')
    unmount()
    fetchMock.mockResolvedValue(page([]))
    render(<ChangeLog kind="product" id="p1" variant="plain" />)
    expect(await screen.findByText('No changes recorded yet.')).toBeInTheDocument()
  })

  it('card variant stays closed and does not fetch until opened', async () => {
    fetchMock.mockResolvedValue(page([entry('1')]))
    render(<ChangeLog kind="order" id="o1" title="History" />)
    expect(fetchMock).not.toHaveBeenCalled()
    const toggle = screen.getByRole('button', { name: /History/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
  })

  it('product preset chips filter the entries', async () => {
    fetchMock.mockResolvedValue(
      page([
        entry('1'),
        entry('2', { actor: { kind: 'admin', name: 'Ravi K' }, parts: [{ entityType: 'products', entityId: 'p1', action: 'update', changes: [{ field: 'name', from: 'a', to: 'b' }] }] }),
      ])
    )
    render(<ChangeLog kind="product" id="p1" variant="plain" preset="product" />)
    await screen.findByText('Asha Rao')
    expect(screen.getByText('Ravi K')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Price & stock' }))
    expect(screen.getByText('Asha Rao')).toBeInTheDocument()
    expect(screen.queryByText('Ravi K')).not.toBeInTheDocument()
  })

  it('the arrow from the old value to the new one turns round where lines run from the right', async () => {
    fetchMock.mockResolvedValue(page([entry('1')]))
    render(<ChangeLog kind="product" id="p1" variant="plain" />)
    await screen.findByText('Asha Rao')
    for (const arrow of screen.getAllByText('→')) expect(arrow).toHaveClass('inline-block', 'rtl:-scale-x-100')
  })

  it('shows a retry when loading fails', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
    fetchMock.mockResolvedValueOnce(page([entry('1')]))
    render(<ChangeLog kind="product" id="p1" variant="plain" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument()
  })

  it('compact variant shows one line per change and opens the full log in a sheet', async () => {
    fetchMock.mockResolvedValue(page([entry('1')]))
    render(<ChangeLog kind="product" id="p1" variant="compact" />)
    expect(await screen.findByText(/^Selling price/)).toHaveTextContent(/^Selling price → /)
    expect(screen.getByText('→')).toHaveClass('inline-block', 'rtl:-scale-x-100')
    expect(screen.getByText('Recent changes')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    await waitFor(() => expect(screen.getByText('Who changed what, and when')).toBeInTheDocument())
  })
})
