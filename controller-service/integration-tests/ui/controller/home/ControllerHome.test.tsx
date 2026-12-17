import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a> }))
vi.mock('@/components/ui/Popover', () => ({
  default: ({ open, children, onDismiss, anchor, placement, fit, ...rest }: any) => (open ? <div {...rest}>{children}</div> : null),
}))
// The shared start page, with its slots in a row.
vi.mock('@/components/admin/home/ChatHome', () => ({
  default: ({ before, name, after, brief, cards, extras, fallback, enabled, box }: any) => (
    <div data-testid="home" data-enabled={String(enabled)} data-box={JSON.stringify(box)}>
      <h1>{before}{name}{after}</h1>
      <p>{brief}</p>
      {enabled ? <>{cards}{extras}</> : <div data-testid="fallback">{fallback}</div>}
    </div>
  ),
}))
let agent: any
vi.mock('@/contexts/AdminAgentContext', () => ({ useAdminAgent: () => agent }))

import ControllerHome from '@controller/components/controller/home/ControllerHome'

const groups: any[] = [
  { id: 'approvals', count: 3, path: '/approvals', tone: 'amber' },
  { id: 'down', count: 1, path: '/store-status/s1', tone: 'red' },
]
const needs: any[] = [
  { key: 'pending_approval', severity: 'warning', title: '3 store applications waiting for approval', href: '/approvals' },
  { key: 'store_down', severity: 'critical', title: '1 live store with the instance stopped', href: '/store-status/s1' },
]
const jump = [{ id: 'tenants', path: '/tenants', label: 'Stores' }, { id: 'billing', path: '/billing', label: 'Billing' }]
const props = (o: any = {}) => ({ name: 'Asha', period: 'morning' as const, groups, needs, today: { revenue: 1500, signups: 2 }, jump, ...o })

beforeEach(() => {
  agent = { chat: { sendMessage: vi.fn() }, enabled: true }
})

describe('ControllerHome', () => {
  it('greets the member and links what waits in the day line, worst first', () => {
    render(<ControllerHome {...props()} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Good morning, Asha')
    expect(screen.getByRole('link', { name: '1 store down' })).toHaveAttribute('href', '/store-status/s1')
    expect(screen.getByRole('link', { name: '3 approvals waiting' })).toHaveAttribute('href', '/approvals')
  })

  it('says all is clear, or counts the unlisted items, when no group fills the day line', () => {
    const { unmount } = render(<ControllerHome {...props({ groups: [], needs: [] })} />)
    expect(screen.getByText('All caught up. Nothing needs you right now.')).toBeInTheDocument()
    unmount()
    render(<ControllerHome {...props({ groups: [] })} />)
    expect(screen.getByText('2 other things are waiting for you.')).toBeInTheDocument()
  })

  it('offers alert cards first, then general ones, and sends the English prompt on a click', () => {
    render(<ControllerHome {...props()} />)
    const names = screen.getAllByRole('button').map(b => b.textContent)
    expect(names[0]).toContain('Check 1 store that is down')
    expect(names[1]).toContain('Review 3 approvals')
    expect(names).toHaveLength(5)
    fireEvent.click(screen.getAllByRole('button')[1])
    expect(agent.chat.sendMessage).toHaveBeenCalledWith(expect.stringContaining('waiting for review'))
  })

  it('shows today as pills and lists what needs the member in a popover with a link to the Overview', () => {
    render(<ControllerHome {...props()} />)
    expect(screen.getByText('Today ₹1,500 revenue')).toBeInTheDocument()
    expect(screen.getByText('2 new stores')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /2 things need you/ }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /3 store applications/ })).toHaveAttribute('href', '/approvals')
    expect(screen.getByRole('link', { name: /See the overview/ })).toHaveAttribute('href', '/overview')
  })

  it('leaves out the numbers it could not read and the shortcuts nobody may open', () => {
    render(<ControllerHome {...props({ today: null, needs: [], groups: [], jump: [] })} />)
    expect(screen.queryByText(/revenue/)).toBeNull()
    expect(screen.queryByRole('button', { name: /things? need you/ })).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Shortcuts' })).toBeNull()
  })

  it('draws the shortcut row and runs the box without files, approvals or a full-agent page', () => {
    render(<ControllerHome {...props()} />)
    expect(screen.getByRole('navigation', { name: 'Shortcuts' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Billing' })).toHaveAttribute('href', '/billing')
    expect(JSON.parse(screen.getByTestId('home').dataset.box!)).toMatchObject({ plain: true, fullHref: null, placeholder: 'Ask anything about the platform' })
  })

  it('passes the assistant switch through', () => {
    agent = { chat: { sendMessage: vi.fn() }, enabled: false }
    render(<ControllerHome {...props()} />)
    expect(screen.getByTestId('home')).toHaveAttribute('data-enabled', 'false')
  })
})
