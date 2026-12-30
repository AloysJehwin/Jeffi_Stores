import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a> }))
vi.mock('@/components/ui/Popover', () => ({
  default: ({ open, children, onDismiss, anchor, placement, fit, ...rest }: any) =>
    open ? (
      <div {...rest}>
        <button onClick={() => onDismiss?.('escape')}>dismiss</button>
        {children}
      </div>
    ) : null,
}))

import { AlertGrid, GlancePills, JumpRow } from '@/components/admin/home/HomeGlance'

const alert = (id: string, tone: 'red' | 'amber', label: string, path = '/admin/orders') => ({ id, count: 1, tone, path, label, group: 'orders' as const })
const snap = (o: any = {}): any => ({ dashboard: true, alerts: [], today: { sales: 1200, orders: 3, pct: null }, yesterday: null, setup: { done: 2, total: 8 }, ...o })

describe('GlancePills', () => {
  it('shows today with the sales and orders, and the setup progress as a link', () => {
    const { container } = render(<GlancePills snapshot={snap()} tourNeeds />)
    expect(screen.getByText('Today ₹1,200 · 3 orders')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Setup 2 of 8/ })).toHaveAttribute('href', '/admin/setup')
    expect(container.querySelector('[data-tour="home.today"]')).not.toBeNull()
  })
  it('leaves out today without the dashboard figures and setup once it is complete', () => {
    render(<GlancePills snapshot={snap({ today: null, setup: null })} tourNeeds />)
    expect(screen.queryByText(/Today/)).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
  it('lists every alert in the things-need-you popover, red first, with the overview link', () => {
    const alerts = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((id, i) => alert(id, i === 8 ? 'red' : 'amber', `row ${id}`, `/admin/${id}`))
    const { container } = render(<GlancePills snapshot={snap({ alerts })} tourNeeds />)
    expect(container.querySelector('[data-tour="home.needs"]')).not.toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /9 things need you/ }))
    const dialog = screen.getByRole('dialog', { name: 'Things that need you' })
    const links = [...dialog.querySelectorAll('a')]
    expect(links.map(a => a.textContent)).toEqual(['row i', 'row a', 'row b', 'row c', 'row d', 'row e', 'row f', 'row g', 'row h', 'See the overview'])
    expect(links[0]).toHaveAttribute('href', '/admin/i')
    expect(links.at(-1)).toHaveAttribute('href', '/admin/dashboard')
    fireEvent.click(screen.getByText('dismiss'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('says one thing in the singular and has no overview link without the dashboard', () => {
    render(<GlancePills snapshot={snap({ dashboard: false, alerts: [alert('a', 'red', 'row a')] })} tourNeeds={false} />)
    const pill = screen.getByRole('button', { name: /1 thing needs you/ })
    expect(pill).not.toHaveAttribute('data-tour')
    fireEvent.click(pill)
    expect(screen.queryByText('See the overview')).toBeNull()
  })
})

describe('JumpRow', () => {
  it('links each shortcut with its label', () => {
    const { container } = render(<JumpRow tiles={[{ id: 'orders', path: '/admin/orders', label: 'Orders' }, { id: 'newProduct', path: '/admin/products/add', label: 'New product' }]} />)
    expect(screen.getByRole('link', { name: 'Orders' })).toHaveAttribute('href', '/admin/orders')
    expect(screen.getByRole('link', { name: 'New product' })).toHaveAttribute('href', '/admin/products/add')
    expect(container.querySelector('[data-tour="home.jump"]')).not.toBeNull()
  })
})

describe('AlertGrid', () => {
  it('shows the alerts as link cards, red first, eight at most', () => {
    const alerts = Array.from({ length: 10 }, (_, i) => alert(`a${i}`, i === 9 ? 'red' : 'amber', `row ${i}`, `/admin/a${i}`))
    const { container } = render(<AlertGrid alerts={alerts} />)
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(8)
    expect(links[0]).toHaveTextContent('row 9')
    expect(links[0]).toHaveAttribute('href', '/admin/a9')
    expect(container.querySelector('[data-tour="home.needs"]')).not.toBeNull()
  })
  it('draws nothing without alerts', () => {
    const { container } = render(<AlertGrid alerts={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
