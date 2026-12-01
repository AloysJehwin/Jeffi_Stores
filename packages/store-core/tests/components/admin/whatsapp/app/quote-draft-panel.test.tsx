import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import WaQuoteDraftPanel from '@/components/admin/whatsapp/app/info/WaQuoteDraftPanel'
import type { CatalogMatch } from '@/lib/support/inbox-types'

const P = (id: string, name: string, price: number): CatalogMatch => ({ productId: id, variantId: null, name, sku: null, price, mrp: null, stockStatus: 'in_stock', stockQty: 5, unit: null, imageUrl: null, url: null, score: 0.9 })
const DRAFT = {
  summary: 'Wants nails and a hammer',
  lines: [
    { key: 'l1', text: '2 kg nails', name: 'nails', qty: 2, unit: 'kg', specs: { size: '2 in' }, matches: [P('p1', 'Steel Nail 2in', 80)], pick: { productId: 'p1', variantId: null }, status: 'matched' },
    { key: 'l2', text: 'hammer', name: 'hammer', qty: null, unit: null, specs: {}, matches: [P('p2', 'Hammer 110g', 300), P('p3', 'Hammer 200g', 450)], pick: null, status: 'ambiguous' },
    { key: 'l3', text: 'weird thing', name: 'thing', qty: 1, unit: null, specs: {}, matches: [], pick: null, status: 'unmatched' },
  ],
}

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
beforeEach(() => {
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith('/ai/quote-draft')) return json(DRAFT)
    if (url.endsWith('/quotations')) return json({ quotationId: 'q1', number: 'QT-7', editUrl: '/admin/quotations/q1/edit', message: { id: 'm1' } })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('WaQuoteDraftPanel', () => {
  it('drafts from the messages and shows matched, ambiguous and unmatched lines', async () => {
    render(<WaQuoteDraftPanel chatId="s1" messageIds={['m1', 'm2']} />)
    expect(await screen.findByText('Wants nails and a hammer', { exact: false })).toBeTruthy()
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ messageIds: ['m1', 'm2'] })
    expect(screen.getAllByTestId('draft-line')).toHaveLength(3)
    expect(screen.getByText('Matched')).toBeTruthy()
    expect(screen.getByText('Choose one')).toBeTruthy()
    expect(screen.getByText('Not found')).toBeTruthy()
    expect(screen.getByTitle('Catalog price').textContent).toBe('₹80')
    expect((screen.getByLabelText('Quantity for Steel Nail 2in') as HTMLInputElement).value).toBe('2')
    expect((screen.getByText('Create quotation').closest('button') as HTMLButtonElement).disabled).toBe(true)
  })

  it('resolves an ambiguous line, drops the unmatched one and creates & sends the PDF', async () => {
    render(<WaQuoteDraftPanel chatId="s1" messageIds={['m1']} />)
    await screen.findByText('Choose one')
    fireEvent.click(screen.getByLabelText('Use Hammer 200g'))
    fireEvent.click(screen.getByLabelText('Drop weird thing'))
    fireEvent.change(screen.getByLabelText('Quantity for Steel Nail 2in'), { target: { value: '3' } })
    expect(screen.getByText('Total ₹690')).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('Shown on the quotation'), { target: { value: 'Deliver Friday' } })
    fireEvent.click(screen.getByText('Create & send PDF'))
    expect(await screen.findByText('QT-7')).toBeTruthy()
    const post = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/quotations'))!
    expect(JSON.parse(post[1].body)).toEqual({ items: [{ productId: 'p1', variantId: null, qty: 3 }, { productId: 'p3', variantId: null, qty: 1 }], notes: 'Deliver Friday', send: true })
    expect(screen.getByText(/created and sent/)).toBeTruthy()
    expect(screen.getByText('Open quotation').closest('a')?.getAttribute('href')).toBe('/admin/quotations/q1/edit')
  })

  it('Create quotation posts send:false', async () => {
    render(<WaQuoteDraftPanel chatId="s1" messageIds={['m1']} />)
    await screen.findByText('Choose one')
    fireEvent.click(screen.getByLabelText('Use Hammer 110g'))
    fireEvent.click(screen.getByLabelText('Drop weird thing'))
    fireEvent.click(screen.getByText('Create quotation'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/quotations'))).toBe(true))
    const post = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/quotations'))!
    expect(JSON.parse(post[1].body).send).toBe(false)
  })

  it('shows which file each line came from and which files could not be read', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.endsWith('/ai/quote-draft')
        ? json({ ...DRAFT, lines: [{ ...DRAFT.lines[0], source: 'list.pdf' }, DRAFT.lines[1]], files: [{ name: 'list.pdf', ok: true }, { name: 'blurry.jpg', ok: false, note: 'The file has no readable text' }] })
        : json({})
    )
    render(<WaQuoteDraftPanel chatId="s1" messageIds={['m1']} />)
    expect(await screen.findByText('From list.pdf')).toBeTruthy()
    expect(screen.getAllByTestId('line-source')).toHaveLength(1)
    expect(screen.getByText(/blurry.jpg/)).toBeTruthy()
    expect(screen.getByText(/The file has no readable text/)).toBeTruthy()
  })
})
