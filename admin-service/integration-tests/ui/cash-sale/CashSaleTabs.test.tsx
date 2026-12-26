import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { asAdmin } from '../_support'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/cash-sale',
  useSearchParams: () => new URLSearchParams(),
}))
let region: any
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region, flags: {} }) }))
vi.mock('@/components/admin/channels/ui', () => ({
  TabActionsHost: ({ children }: any) => <>{children}</>,
  Tabs: ({ tabs }: any) => <div role="tablist">{tabs.map((t: any) => <button key={t.id} role="tab">{t.label}</button>)}</div>,
}))
vi.mock('@/components/admin/drafts/PageDrafts', () => ({ default: ({ children }: any) => <>{children}</>, DraftsTabLabel: ({ label }: any) => <>{label}</> }))
vi.mock('@/components/admin/line-items/DocumentAddonsManager', () => ({ default: () => <p>addons</p> }))
vi.mock('@admin/app/(admin)/admin/cash-sale/_components/CashSaleOverview', () => ({ default: () => <p>overview</p> }))
vi.mock('@admin/app/(admin)/admin/cash-sale/_components/HeldBills', () => ({ default: () => <p>held</p> }))
vi.mock('@admin/app/(admin)/admin/cash-sale/CashSaleClient', () => ({
  default: ({ onViewChange }: any) => (
    <div>
      <p>sales-list</p>
      <button onClick={() => onViewChange?.('new')}>open-form</button>
      <button onClick={() => onViewChange?.('receipt')}>open-receipt</button>
      <button onClick={() => onViewChange?.('list')}>back-to-list</button>
    </div>
  ),
}))

import CashSaleTabs from '@admin/app/(admin)/admin/cash-sale/CashSaleTabs'

const NOTE = /require certified till software/

describe('CashSaleTabs', () => {
  beforeEach(() => {
    region = { country: 'IN', isIndia: true }
  })

  it('names the first tab after the sales it lists, not after a new sale', () => {
    render(asAdmin(<CashSaleTabs />))
    expect(screen.getByRole('tab', { name: 'Cash Sales' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'New sale' })).not.toBeInTheDocument()
    expect(screen.getByText('sales-list')).toBeInTheDocument()
  })

  it('a store in Europe reads the till note above the sale form, only while the form is open', () => {
    region = { country: 'DE', isIndia: false }
    render(asAdmin(<CashSaleTabs />))
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('open-form'))
    expect(screen.getByText('Some countries require certified till software. This counter sale has none: ask your tax adviser before you take cash here.')).toBeInTheDocument()
    fireEvent.click(screen.getByText('open-receipt'))
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('back-to-list'))
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument()
  })

  it('a store in India or outside Europe sells without the note', () => {
    for (const country of ['IN', 'US']) {
      region = { country, isIndia: country === 'IN' }
      const { unmount } = render(asAdmin(<CashSaleTabs />))
      fireEvent.click(screen.getByText('open-form'))
      expect(screen.queryByText(NOTE)).not.toBeInTheDocument()
      unmount()
    }
  })
})
