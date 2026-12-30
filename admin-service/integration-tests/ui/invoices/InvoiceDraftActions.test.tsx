import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { InvoiceDraftNote, InvoiceDraftRowExtra, INVOICE_DRAFT_EVENT, useInvoiceDrafts } from '@admin/app/(admin)/admin/invoices/_components/InvoiceDraftActions'

vi.mock('@/lib/client/live-refresh', () => ({ useLiveRefresh: () => {} }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region: { currency: 'INR' } }) }))
const confirm = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirm }))

const row = { resourceType: 'invoice', resourceId: 'd1' } as any
const draft = (over: Record<string, unknown> = {}) => ({ id: 'd1', order_number: 'ORD-D1', total_amount: '4998.00', total_items: 2, short_items: 1, out_of_stock_items: 1, ...over })

describe('InvoiceDraftRowExtra', () => {
  let heard: any[]
  const listen = (e: Event) => heard.push((e as CustomEvent).detail)
  beforeEach(() => {
    heard = []
    confirm.mockReset().mockResolvedValue(true)
    window.addEventListener(INVOICE_DRAFT_EVENT, listen)
    return () => window.removeEventListener(INVOICE_DRAFT_EVENT, listen)
  })

  it('shows the stock check, asks once naming the order and the amount, then asks for Finalize with the row to tell', async () => {
    const done = vi.fn()
    render(<InvoiceDraftRowExtra r={row} draft={draft()} onChanged={done} />)
    expect(screen.getByText('1 of 2 out of stock')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Finalize' }))
    await waitFor(() => expect(heard).toEqual([{ id: 'd1', action: 'finalize', done }]))
    expect(confirm).toHaveBeenCalledTimes(1)
    const asked = confirm.mock.calls[0][0]
    expect(asked.message).toContain('ORD-D1')
    expect(asked.message).toContain('4,998.00')
    expect(asked.confirmLabel).toBe('Finalize')
  })

  it('does not finalise when the question is declined', async () => {
    confirm.mockResolvedValue(false)
    render(<InvoiceDraftRowExtra r={row} draft={draft()} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Finalize' }))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(heard).toEqual([])
  })

  it('an amendment publishes onto its original, without a stock check', () => {
    render(<InvoiceDraftRowExtra r={row} draft={draft({ order_number: 'AMD-9' })} onChanged={vi.fn()} />)
    expect(screen.queryByText('1 of 2 out of stock')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Publish Amendment' }))
    expect(heard[0]).toMatchObject({ id: 'd1', action: 'amendment' })
  })

  it('the row note shows the order number and the amount', () => {
    render(<InvoiceDraftNote draft={draft()} />)
    expect(screen.getByText('ORD-D1')).toBeInTheDocument()
    expect(screen.getByText(/4,998\.00/)).toBeInTheDocument()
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
