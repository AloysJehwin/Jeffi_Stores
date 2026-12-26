import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { EnquiryDetail } from '@/lib/enquiries/detail'
import { asMember } from '../_support'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/admin/enquiries/e1/view', useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
const showToast = vi.hoisted(() => vi.fn())
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true }))
vi.mock('@/components/admin/change-log', () => ({ ChangeLog: () => <div>changelog</div> }))
vi.mock('@/components/admin/share/ShareMenu', () => ({ default: () => <div>share</div> }))
vi.mock('@/components/admin/whatsapp/WhatsAppTextDialog', () => ({
  default: ({ open, url, draft, topic }: any) => {
    if (!open) return null
    const info = { customer: { name: 'Ravi Kumar' }, source: 'IndiaMART', product: 'Angle grinder' }
    return <div data-testid="wa" data-url={url}>{draft(info)} | {topic(info)}</div>
  },
}))

import EnquiryDetailClient from '@admin/app/(admin)/admin/enquiries/[id]/EnquiryDetailClient'

const enquiry = (over: Partial<EnquiryDetail> = {}): EnquiryDetail => ({
  id: 'e1', source: 'indiamart', external_id: '20261226001', via: 'push', kind: 'buy_lead', received_at: '2026-12-26T05:00:00Z',
  buyer_name: 'Ravi Kumar', buyer_company: 'Kumar Works', buyer_phone: '+91-9876543210', buyer_phone_alt: null, buyer_email: 'ravi@example.test', buyer_email_alt: null,
  buyer_address: '12 Mill Road', buyer_city: 'Pune', buyer_state: 'Maharashtra', buyer_pincode: '411001', buyer_country: 'IN', do_not_call: false,
  product_name: 'Angle grinder', category_name: 'Power tools', quantity: '10 pieces', subject: 'Requirement for grinder', message: 'Please send your best price.\nNeeded this week.', call_seconds: null,
  status: 'new', assigned_to: null, assigned_name: null, replied_at: null, note: null, raw: { UNIQUE_QUERY_ID: '20261226001', EXTRA_FIELD: 'kept' },
  product: null, customer: null, quotation: null, order: null, others: [], orders: null, ...over,
})
const PEOPLE = [{ id: 'a1', name: 'Asha' }, { id: 'a2', name: 'Vikram' }]
const ALL = ['enquiries:read', 'enquiries:write', 'quotations:read', 'quotations:write', 'whatsapp:read', 'whatsapp:write', 'mailer:write', 'tasks:write', 'customers:read', 'products:read', 'orders:read']

const fetchMock = vi.fn()
const answer = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => body })
let current: EnquiryDetail
const draw = (scopes = ALL, me: string | null = 'a1') => render(asMember(<EnquiryDetailClient initial={current} people={PEOPLE} me={me} />, scopes))
const sent = (method: string, url = '/api/admin/enquiries/e1') =>
  fetchMock.mock.calls.filter(([u, i]) => u === url && (i?.method ?? 'GET') === method).map(([, i]) => (i.body ? JSON.parse(i.body) : undefined))
const pick = (label: string, option: string) => {
  fireEvent.click(screen.getByLabelText(label))
  fireEvent.click(screen.getByRole('option', { name: option }))
}

describe('EnquiryDetailClient', () => {
  beforeEach(() => {
    current = enquiry()
    push.mockReset()
    showToast.mockReset()
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (url === '/api/admin/enquiries/e1' && method === 'PATCH') {
        const { assignedTo, ...rest } = JSON.parse(String(init!.body))
        current = { ...current, status: 'in_work', ...rest, ...(assignedTo !== undefined ? { assigned_to: assignedTo } : {}) }
        return answer({ enquiry: current })
      }
      if (url === '/api/admin/enquiries/e1' && method === 'GET') return answer({ enquiry: current })
      if (url === '/api/admin/enquiries/e1/quotation') return answer({ quotationId: 'q1', number: null, created: true })
      if (url.startsWith('/api/admin/labels/products'))
        return answer({ products: [{ id: 'variant:v1', product_id: 'p1', variant_id: 'v1', name: 'Grinder X', variant_name: '125 mm', sku: 'GX-125' }, { id: 'subvariant:s1', product_id: 'p1', variant_id: 'v1', name: 'Grinder X', variant_name: '125 mm red', sku: 'GX-R' }] })
      return answer({ success: true })
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows who asks, for what, and the ways to answer', () => {
    draw()
    expect(screen.getByRole('heading', { name: 'Angle grinder' })).toBeInTheDocument()
    expect(screen.getByText('Ravi Kumar · Kumar Works · Pune')).toBeInTheDocument()
    expect(screen.getByText('Buy lead')).toBeInTheDocument()
    expect(screen.getByText('10 pieces')).toBeInTheDocument()
    expect(screen.getByText(/Please send your best price/)).toBeInTheDocument()
    expect(screen.getByText('12 Mill Road, Pune 411001, Maharashtra')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:+919876543210')
    // Fields without a place of their own are still there.
    expect(screen.getByText('EXTRA_FIELD')).toBeInTheDocument()
    expect(screen.queryByText(/do not call/)).toBeNull()
  })

  it('names the country of a buyer abroad, never by its code, and not the own one', () => {
    for (const [given, shown] of [['AE', ', United Arab Emirates'], ['Nepal', ', Nepal'], ['India', ''], ['Elsewhere', ', Elsewhere'], [null, '']] as const) {
      current = enquiry({ buyer_state: null, buyer_country: given })
      const { unmount } = draw()
      expect(screen.getByText(`12 Mill Road, Pune 411001${shown}`)).toBeInTheDocument()
      unmount()
    }
  })

  it('makes a quotation and opens it for editing', async () => {
    draw()
    fireEvent.click(screen.getByRole('button', { name: 'Make a quotation' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/quotations\?view=editor&edit=q1$/)))
    expect(sent('POST', '/api/admin/enquiries/e1/quotation')).toHaveLength(1)
  })

  it('leads to the quotation once there is one, and to the order made from it', () => {
    current = enquiry({ status: 'won', quotation: { id: 'q1', number: 'QT-7', status: 'accepted' }, order: { id: 'o1', number: 'ORD-9' } })
    draw()
    expect(screen.queryByRole('button', { name: 'Make a quotation' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Open quotation' })).toHaveAttribute('href', expect.stringMatching(/quotations\/q1\/view$/))
    expect(screen.getByRole('link', { name: 'ORD-9' })).toHaveAttribute('href', expect.stringMatching(/orders\/o1\/view$/))
  })

  it('changes the status, the person and the note', async () => {
    draw()
    pick('Status', 'Lost')
    await waitFor(() => expect(sent('PATCH')).toEqual([{ status: 'lost' }]))
    await waitFor(() => expect(screen.getByLabelText('Status')).toHaveTextContent('Lost'))
    fireEvent.click(screen.getByRole('button', { name: 'Assign to me' }))
    await waitFor(() => expect(screen.getByLabelText('Assigned to')).toHaveTextContent('Asha'))
    expect(screen.queryByRole('button', { name: 'Assign to me' })).toBeNull()
    pick('Assigned to', 'Nobody')
    await waitFor(() => expect(sent('PATCH').at(-1)).toEqual({ assignedTo: null }))
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Call after 5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent('PATCH').at(-1)).toEqual({ note: 'Call after 5' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull())
  })

  it('says so when a change is refused, and keeps what was there', async () => {
    fetchMock.mockResolvedValueOnce(answer({ error: 'Choose somebody who can read enquiries' }, false))
    draw()
    pick('Assigned to', 'Vikram')
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Choose somebody who can read enquiries', 'error'))
    expect(screen.getByLabelText('Assigned to')).toHaveTextContent('Nobody')
  })

  it('puts a product of the store in place of the buyer’s words', async () => {
    draw()
    fireEvent.click(screen.getByRole('button', { name: 'Choose a product' }))
    fireEvent.change(screen.getByLabelText('Search by name or SKU'), { target: { value: 'grinder' } })
    const hit = await screen.findByText('Grinder X - 125 mm')
    // An option below a variant can't be kept on an enquiry.
    expect(screen.queryByText('Grinder X - 125 mm red')).toBeNull()
    fireEvent.click(hit)
    await waitFor(() => expect(sent('PATCH')).toEqual([{ product: { productId: 'p1', variantId: 'v1' } }]))
  })

  it('answers by mail with words the staff member can change, and nothing goes out before', async () => {
    draw()
    fireEvent.click(screen.getByRole('button', { name: 'Send an email' }))
    const box = await screen.findByRole('dialog')
    expect(within(box).getByText('To ravi@example.test')).toBeInTheDocument()
    expect(within(box).getByLabelText('Subject')).toHaveValue('Your enquiry about Angle grinder')
    const text = within(box).getByLabelText('Message')
    expect((text as HTMLTextAreaElement).value).toContain('Hi Ravi,\nThank you for your enquiry on IndiaMART about Angle grinder.')
    expect(sent('POST', '/api/admin/enquiries/e1/mail')).toHaveLength(0)
    fireEvent.change(text, { target: { value: 'The price is on its way.' } })
    fireEvent.click(within(box).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent('POST', '/api/admin/enquiries/e1/mail')).toEqual([{ subject: 'Your enquiry about Angle grinder', body: 'The price is on its way.' }]))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('opens WhatsApp with a first message', () => {
    draw()
    fireEvent.click(screen.getByRole('button', { name: 'Text on WhatsApp' }))
    const wa = screen.getByTestId('wa')
    expect(wa).toHaveAttribute('data-url', '/api/admin/enquiries/e1/whatsapp')
    expect(wa).toHaveTextContent('Hi Ravi, Thank you for your enquiry on IndiaMART about Angle grinder. | your enquiry about Angle grinder')
  })

  it('sets a reminder for tomorrow unless another time is chosen', async () => {
    draw()
    fireEvent.click(screen.getByRole('button', { name: 'Remind me' }))
    const box = await screen.findByRole('dialog')
    fireEvent.change(within(box).getByLabelText('Note'), { target: { value: 'Ask for the size' } })
    fireEvent.click(within(box).getByRole('button', { name: 'Set reminder' }))
    await waitFor(() => expect(sent('POST', '/api/admin/enquiries/e1/reminder')).toHaveLength(1))
    const [body] = sent('POST', '/api/admin/enquiries/e1/reminder')
    expect(body.note).toBe('Ask for the size')
    expect(Date.parse(body.remindAt) - Date.now()).toBeGreaterThan(23 * 3_600_000)
  })

  it('deletes after asking and goes back to the list', async () => {
    draw()
    const del = screen.queryByRole('button', { name: 'Delete' })
    if (del) fireEvent.click(del)
    else {
      fireEvent.click(screen.getByRole('button', { name: /more/i }))
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    }
    await waitFor(() => expect(sent('DELETE')).toHaveLength(1))
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/enquiries$/)))
  })

  it('shows the buyer’s other enquiries and the orders of the account', () => {
    current = enquiry({
      do_not_call: true,
      customer: { id: 'u1', name: 'Ravi Kumar', email: 'ravi@example.test', orders: 7 },
      others: [{ id: 'e0', source: 'justdial', received_at: '2026-12-01T05:00:00Z', product_name: null, category_name: 'Hardware shops', status: 'lost' }],
      orders: [{ id: 'o1', order_number: 'ORD-1', created_at: '2026-11-01T05:00:00Z', status: 'delivered', total: 1500 }],
    })
    draw()
    expect(screen.getByText('7 orders so far')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /ORD-1/ })).toHaveAttribute('href', expect.stringMatching(/orders\/o1\/view$/))
    expect(screen.getByRole('link', { name: /Hardware shops/ })).toHaveAttribute('href', expect.stringMatching(/enquiries\/e0\/view$/))
    expect(screen.getByRole('link', { name: 'Ravi Kumar' })).toHaveAttribute('href', expect.stringMatching(/customers\/u1\/view$/))
    expect(screen.getByText('IndiaMART marks this number as do not call.')).toBeInTheDocument()
  })

  it('lets somebody who may only read look, and nothing more', () => {
    current = enquiry({ note: 'Asked twice', assigned_to: 'a2', assigned_name: 'Vikram' })
    draw(['enquiries:read'])
    expect(screen.getByText('Asked twice')).toBeInTheDocument()
    expect(screen.getByText('Vikram')).toBeInTheDocument()
    for (const name of ['Make a quotation', 'Send an email', 'Text on WhatsApp', 'Remind me', 'Choose a product', 'Choose an account', 'Delete']) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.queryByLabelText('Assigned to')).toBeNull()
  })
})
