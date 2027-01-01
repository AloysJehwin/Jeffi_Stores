import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a> }))
vi.mock('@/components/ui/Popover', () => ({
  default: ({ open, children, onDismiss, anchor, placement, fit, ...rest }: any) => (open ? <div {...rest}>{children}</div> : null),
}))
// The chat panel, with the slots Home fills: the start content shows only while the chat has no messages.
vi.mock('@/components/admin/agent/AgentChatPanel', () => ({
  default: ({ chat, before, aboveComposer, belowComposer }: any) => (
    <div data-testid="panel" data-started={String(chat.turns.length > 0)}>
      {before}
      {aboveComposer}
      <div data-tour="home.agent">composer</div>
      {belowComposer}
    </div>
  ),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ RequireWrite: ({ children }: any) => <>{children}</> }))
let agent: any
vi.mock('@/contexts/AdminAgentContext', () => ({ useAdminAgent: () => agent }))

import HomeAgentLocked from '@/components/admin/home/HomeAgentLocked'
import HomeClient from '@/components/admin/home/HomeClient'
import { announceAgentChange } from '@/lib/client/agent-events'

const alert = (id: string, count: number, tone: 'red' | 'amber', label: string, path = '/admin/orders') => ({ id, count, tone, path, label, group: 'orders' as const })
const snapshot = (alerts: any[] = [alert('pendingOrders', 4, 'amber', '4 pending orders', '/admin/orders?status=pending'), alert('openReturns', 2, 'red', '2 open returns', '/admin/returns')]): any => ({
  dashboard: true,
  alerts,
  today: { sales: 1200, orders: 3, pct: 5 },
  yesterday: { sales: 8000, orders: 6 },
  setup: { done: 2, total: 9 },
})
const jump = [{ id: 'orders', path: '/admin/orders', label: 'Orders' }]
const props = (o: any = {}) => ({ name: 'Asha', period: 'morning' as const, snapshot: snapshot(), jump, refresh: vi.fn().mockResolvedValue(null), ...o })

beforeEach(() => {
  agent = { chat: { turns: [], sendMessage: vi.fn(), reset: vi.fn(), conversationId: null }, enabled: true }
})

describe('HomeClient on a plan without the assistant', () => {
  const off = () => {
    agent = { ...agent, enabled: false }
  }

  it('shows the owner the locked prompt box, with the plan that has it', () => {
    off()
    render(<HomeClient {...props({ assistantOffer: { planName: 'Pro', href: 'https://ecom.example/dashboard/compute?tenant=asha' } })} />)
    const box = screen.getByRole('link', { name: /Ask anything about your store.*Included from the Pro plan.*See plans/ })
    expect(box).toHaveAttribute('href', 'https://ecom.example/dashboard/compute?tenant=asha')
  })

  it('names no plan when none is known', () => {
    render(<HomeAgentLocked planName={null} href="/plans" />)
    expect(screen.getByRole('link')).toHaveAttribute('href', '/plans')
    expect(screen.queryByText(/Included from/)).toBeNull()
  })

  it('shows nothing of it to the team, nor where the assistant is there', () => {
    off()
    const { unmount } = render(<HomeClient {...props()} />)
    expect(screen.queryByText('See plans')).toBeNull()
    unmount()
    agent = { ...agent, enabled: true }
    render(<HomeClient {...props({ assistantOffer: { planName: null, href: '/x' } })} />)
    expect(screen.queryByText('See plans')).toBeNull()
  })
})

describe('HomeClient brief', () => {
  it('greets by name and links each count in the day line, red counts in red', () => {
    render(<HomeClient {...props()} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Good morning, Asha' })).toBeInTheDocument()
    const ship = screen.getByRole('link', { name: '4 orders to ship' })
    expect(ship).toHaveAttribute('href', '/admin/orders?status=pending')
    expect(ship.className).toContain('text-foreground')
    const returns = screen.getByRole('link', { name: '2 returns waiting' })
    expect(returns).toHaveAttribute('href', '/admin/returns')
    expect(returns.className).toContain('text-red-600')
    expect(screen.getByText(/Yesterday: ₹8,000 from 6 orders\./)).toBeInTheDocument()
  })
  it('says everything is done when nothing waits, and hides yesterday with no dashboard figures', () => {
    render(<HomeClient {...props({ snapshot: { ...snapshot([]), yesterday: null } })} />)
    expect(screen.getByText('All caught up. Nothing needs you right now.')).toBeInTheDocument()
    expect(screen.queryByText(/Yesterday/)).toBeNull()
  })
  it('counts what the day line does not name', () => {
    const three = ['pendingReviews', 'churnHigh', 'supportOpen'].map(id => alert(id, 1, 'amber', id))
    render(<HomeClient {...props({ snapshot: snapshot(three) })} />)
    expect(screen.getByText(/3 other things are waiting for you\./)).toBeInTheDocument()
  })
})

describe('HomeClient with the agent', () => {
  it('shows the start page with the composer, prompt cards, glance pills and shortcuts, and the tour targets', () => {
    const { container } = render(<HomeClient {...props()} />)
    expect(screen.getByTestId('panel')).toHaveAttribute('data-started', 'false')
    expect(screen.getByRole('button', { name: /Ship 4 waiting orders/ })).toBeInTheDocument()
    expect(screen.getByText('Today ₹1,200 · 3 orders')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Orders' })).toHaveAttribute('href', '/admin/orders')
    for (const tour of ['home.brief', 'home.agent', 'home.chips', 'home.needs', 'home.today', 'home.jump']) expect(container.querySelector(`[data-tour="${tour}"]`)).not.toBeNull()
  })
  it('shows alert-driven cards first, filled up with general ones, four at most', () => {
    render(<HomeClient {...props()} />)
    const cards = screen.getAllByRole('button').filter(b => /Ship|Review|How did|Which products/.test(b.textContent ?? ''))
    expect(cards.map(b => b.textContent)).toEqual([
      'Ship 4 waiting ordersWaiting to ship',
      'Review 2 open returnsWaiting for review',
      'How did my store do this week?Sales and orders',
      'Which products sell best?Top ten this month',
    ])
  })
  it('sends a card click to the chat', () => {
    render(<HomeClient {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: /Ship 4 waiting orders/ }))
    expect(agent.chat.sendMessage).toHaveBeenCalledWith('List the orders waiting to be shipped and help me ship them.')
  })
  it('lists every alert in the things-need-you popover', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => alert(id, 1, i % 2 ? 'red' : 'amber', `row ${id}`))
    render(<HomeClient {...props({ snapshot: snapshot(six) })} />)
    fireEvent.click(screen.getByRole('button', { name: /6 things need you/ }))
    const dialog = screen.getByRole('dialog', { name: 'Things that need you' })
    expect([...dialog.querySelectorAll('a')].map(a => a.textContent)).toEqual(['row b', 'row d', 'row f', 'row a', 'row c', 'row e', 'See the overview'])
  })
  it('folds the start content away once the chat has messages, and brings it back when it is cleared', () => {
    agent.chat.turns = [{ id: 't1' }]
    const { rerender } = render(<HomeClient {...props()} />)
    expect(screen.getByTestId('panel')).toHaveAttribute('data-started', 'true')
    expect(screen.queryByRole('button', { name: /Ship 4 waiting orders/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'New chat' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    expect(agent.chat.reset).toHaveBeenCalledTimes(1)
    agent = { ...agent, chat: { ...agent.chat, turns: [] } }
    rerender(<HomeClient {...props()} />)
    expect(screen.getByTestId('panel')).toHaveAttribute('data-started', 'false')
    expect(screen.getByRole('button', { name: /Ship 4 waiting orders/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New chat' })).toBeNull()
  })
  it('refreshes the numbers in place after an approved change', async () => {
    const next = snapshot([alert('openReturns', 1, 'red', '1 open return', '/admin/returns')])
    const refresh = vi.fn().mockResolvedValue({ ...next, today: { sales: 5000, orders: 7, pct: null } })
    render(<HomeClient {...props({ refresh })} />)
    act(() => announceAgentChange(['update_order']))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByText('Today ₹5,000 · 7 orders')).toBeInTheDocument())
    expect(screen.getByRole('link', { name: '1 return waiting' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Review the open return/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ship/ })).toBeNull()
  })
  it('keeps what it shows when the refresh fails', async () => {
    const refresh = vi.fn().mockRejectedValue(new Error('down'))
    render(<HomeClient {...props({ refresh })} />)
    act(() => announceAgentChange([]))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(screen.getByText('Today ₹1,200 · 3 orders')).toBeInTheDocument()
  })
  it('leaves out the pills it has no data for, and the shortcuts when there are none', () => {
    render(<HomeClient {...props({ snapshot: { ...snapshot([]), today: null, setup: null }, jump: [] })} />)
    expect(screen.queryByText(/Today ₹/)).toBeNull()
    expect(screen.queryByRole('link', { name: /Setup/ })).toBeNull()
    expect(screen.queryByRole('navigation')).toBeNull()
  })
})

describe('HomeClient without the agent', () => {
  beforeEach(() => {
    agent = { ...agent, enabled: false }
  })
  it('has no composer and no prompt cards, but the alert cards (eight at most, red first), pills and shortcuts', () => {
    const many = Array.from({ length: 9 }, (_, i) => alert(`a${i}`, 1, i === 8 ? 'red' : 'amber', `row ${i}`, `/admin/a${i}`))
    const { container } = render(<HomeClient {...props({ snapshot: snapshot(many) })} />)
    expect(screen.queryByTestId('panel')).toBeNull()
    expect(screen.queryByText('composer')).toBeNull()
    expect(screen.queryByRole('button', { name: /How did my store/ })).toBeNull()
    const grid = container.querySelector('[data-tour="home.needs"]') as HTMLElement
    const links = [...grid.querySelectorAll('a')]
    expect(links).toHaveLength(8)
    expect(links[0]).toHaveTextContent('row 8')
    expect(screen.getByText('Today ₹1,200 · 3 orders')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Orders' })).toBeInTheDocument()
  })
  it('keeps the greeting and day line', () => {
    render(<HomeClient {...props()} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Good morning, Asha' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '4 orders to ship' })).toBeInTheDocument()
  })
})
