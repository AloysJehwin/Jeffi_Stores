import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { asMember } from '../_support'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/admin/enquiries', useSearchParams: () => new URLSearchParams() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }), useToastOptional: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => async () => true }))

import EnquiriesTable, { type EnquiryListRow } from '@admin/app/(admin)/admin/enquiries/_components/EnquiriesTable'
import EnquiriesMobileList from '@admin/app/(admin)/admin/enquiries/_components/EnquiriesMobileList'

const row = (over: Partial<EnquiryListRow> = {}): EnquiryListRow => ({
  id: 'e1', href: '/admin/enquiries/e1/view', source: 'indiamart', kind: 'message', received_at: '2026-12-24T05:00:00Z', status: 'new', waiting: true,
  buyer_name: 'Ravi Kumar', buyer_company: 'Kumar Works', buyer_phone: '+91-9876543210', buyer_city: 'Pune', buyer_state: 'Maharashtra', do_not_call: false,
  product: 'Angle grinder', quantity: '10 pieces', assigned: 'Asha', quotation_id: null, ...over,
})
const draw = (props: Partial<Parameters<typeof EnquiriesTable>[0]> = {}) =>
  render(asMember(<EnquiriesTable rows={[row()]} total={1} page={1} pageSize={25} filtered={false} connected {...props} />, ['enquiries:read']))

describe('EnquiriesTable', () => {
  it('lists who asks for what, from where, and who waits', () => {
    draw({ rows: [row(), row({ id: 'e2', href: '/admin/enquiries/e2/view', source: 'justdial', kind: 'call', waiting: false, status: 'quoted', buyer_name: null, buyer_company: null, product: null, quantity: null })], total: 2 })
    const table = within(screen.getByRole('table'))
    expect(table.getByRole('link', { name: 'Ravi Kumar' })).toHaveAttribute('href', '/admin/enquiries/e1/view')
    expect(table.getByText('Kumar Works · Pune, Maharashtra')).toBeInTheDocument()
    expect(table.getByText('Angle grinder')).toBeInTheDocument()
    expect(table.getByText('Quantity: 10 pieces')).toBeInTheDocument()
    expect(table.getByText('IndiaMART')).toBeInTheDocument()
    expect(table.getByText('JustDial')).toBeInTheDocument()
    expect(table.getByText('Phone call')).toBeInTheDocument()
    expect(table.getAllByText('Waiting')).toHaveLength(1)
    // No name: the number leads to it.
    expect(table.getByRole('link', { name: '+91-9876543210' })).toHaveAttribute('href', '/admin/enquiries/e2/view')
    expect(table.getByText('No product named')).toBeInTheDocument()
  })

  it('leads to the settings while no site is connected, and says so when a filter leaves nothing', () => {
    const { unmount } = draw({ rows: [], total: 0, connected: false })
    expect(screen.getAllByRole('link', { name: 'Connect a site' })[0]).toHaveAttribute('href', expect.stringMatching(/enquiries\/sources$/))
    unmount()
    const second = draw({ rows: [], total: 0 })
    expect(screen.getAllByText('No enquiries yet').length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: 'Connect a site' })).toBeNull()
    second.unmount()
    draw({ rows: [], total: 0, filtered: true })
    expect(screen.getAllByText('No enquiries match these filters').length).toBeGreaterThan(0)
  })
})

describe('EnquiriesMobileList', () => {
  it('shows a card per enquiry that opens it or calls', async () => {
    render(asMember(<EnquiriesMobileList rows={[row()]} />, ['enquiries:read']))
    expect(screen.getByText('Angle grinder')).toBeInTheDocument()
    expect(screen.getByText('Quantity: 10 pieces · Pune · Maharashtra')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Ravi Kumar/ }))
    expect(await screen.findByText('Call')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Open enquiry' })[0]).toHaveAttribute('href', '/admin/enquiries/e1/view')
  })
})
