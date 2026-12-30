import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { InvoiceDraftRowExtra, INVOICE_DRAFT_EVENT, useInvoiceDrafts } from '@admin/app/(admin)/admin/invoices/_components/InvoiceDraftActions'

vi.mock('@/lib/client/live-refresh', () => ({ useLiveRefresh: () => {} }))

const row = { resourceType: 'invoice', resourceId: 'd1' } as any
const draft = (over: Record<string, unknown> = {}) => ({ id: 'd1', order_number: 'ORD-D1', total_items: 2, short_items: 1, out_of_stock_items: 1, ...over })

describe('InvoiceDraftRowExtra', () => {
  let heard: any[]
  const listen = (e: Event) => heard.push((e as CustomEvent).detail)
  beforeEach(() => {
    heard = []
    window.addEventListener(INVOICE_DRAFT_EVENT, listen)
    return () => window.removeEventListener(INVOICE_DRAFT_EVENT, listen)
  })

  it('shows the stock check and asks for Finalize with the row to tell', () => {
    const done = vi.fn()
    render(<InvoiceDraftRowExtra r={row} draft={draft()} onChanged={done} />)
    expect(screen.getByText('1 of 2 out of stock')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Finalize' }))
    expect(heard).toEqual([{ id: 'd1', action: 'finalize', done }])
  })

  it('an amendment publishes onto its original, without a stock check', () => {
    render(<InvoiceDraftRowExtra r={row} draft={draft({ order_number: 'AMD-9' })} onChanged={vi.fn()} />)
    expect(screen.queryByText('1 of 2 out of stock')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Publish Amendment' }))
    expect(heard[0]).toMatchObject({ id: 'd1', action: 'amendment' })
  })

  it('shows nothing before the draft is read', () => {
    const { container } = render(<InvoiceDraftRowExtra r={row} draft={undefined} onChanged={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('useInvoiceDrafts', () => {
  it('reads the draft invoices by id, null until read', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ drafts: [draft(), draft({ id: 'd2' })] }) })
    vi.stubGlobal('fetch', fetchMock)
    let seen: any = 'unset'
    function Probe() {
      seen = useInvoiceDrafts().byId
      return null
    }
    render(<Probe />)
    await waitFor(() => expect(seen && Object.keys(seen)).toEqual(['d1', 'd2']))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/invoices/drafts', { credentials: 'include' })
    vi.unstubAllGlobals()
  })
})
