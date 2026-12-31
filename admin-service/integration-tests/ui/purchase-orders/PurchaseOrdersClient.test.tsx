import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { asAdmin, asMember } from '../_support'

const push = vi.fn()
let sp = new URLSearchParams()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useSearchParams: () => sp }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@admin/app/(admin)/admin/purchase-orders/_components/PurchaseOrdersOverview', () => ({ default: () => <div>overview-body</div> }))
vi.mock('@admin/app/(admin)/admin/purchase-orders/_components/PurchaseOrdersTab', () => ({
  default: ({ initialPO, onOneOpen }: any) => (
    <div>
      orders-body:{initialPO ?? 'none'}
      <button onClick={() => onOneOpen(true)}>open one</button>
    </div>
  ),
}))
vi.mock('@/components/admin/drafts/PageDrafts', () => ({
  default: ({ type }: any) => <div>drafts:{type}</div>,
  DraftsTabLabel: () => <span>Drafts</span>,
}))

import PurchaseOrdersClient from '@admin/app/(admin)/admin/purchase-orders/_components/PurchaseOrdersClient'

describe('PurchaseOrdersClient', () => {
  beforeEach(() => {
    sp = new URLSearchParams()
  })

  it('defaults to the overview tab', () => {
    render(asAdmin(<PurchaseOrdersClient />))
    expect(screen.getByText('overview-body')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Purchase orders' })).toBeInTheDocument()
  })

  it('a ?po= deep link opens the list on that order', () => {
    sp = new URLSearchParams('po=PO-17')
    render(asAdmin(<PurchaseOrdersClient />))
    expect(screen.getByText('orders-body:PO-17')).toBeInTheDocument()
  })

  it('keeps the period its line under the tabs on phones for the list only, not for one open order', () => {
    sp = new URLSearchParams('tab=orders')
    const { container } = render(asAdmin(<PurchaseOrdersClient />))
    const kept = () => container.innerHTML.includes('max-md:min-h-control max-md:flex-auto')
    expect(kept()).toBe(true)
    fireEvent.click(screen.getByText('open one'))
    expect(kept()).toBe(false)
  })

  it('renders the drafts tab as the one drafts list of every PO draft type', () => {
    sp = new URLSearchParams('tab=drafts')
    render(asAdmin(<PurchaseOrdersClient />))
    expect(screen.getByText('drafts:po_new,purchase_order,po_receive')).toBeInTheDocument()
  })

  it('clicking a tab pushes its URL without scrolling', () => {
    render(asAdmin(<PurchaseOrdersClient />))
    fireEvent.click(screen.getByRole('tab', { name: 'Purchase orders' }))
    expect(push.mock.calls[0][0]).toContain('/admin/purchase-orders')
    expect(push.mock.calls[0][0]).toContain('tab=orders')
    expect(push.mock.calls[0][1]).toEqual({ scroll: false })
  })

  it('gates the New purchase order action on inventory write', () => {
    const { unmount } = render(asAdmin(<PurchaseOrdersClient />))
    expect(screen.getByRole('link', { name: 'New purchase order' })).toBeInTheDocument()
    unmount()
    render(asMember(<PurchaseOrdersClient />, []))
    expect(screen.queryByRole('link', { name: 'New purchase order' })).not.toBeInTheDocument()
  })
})
