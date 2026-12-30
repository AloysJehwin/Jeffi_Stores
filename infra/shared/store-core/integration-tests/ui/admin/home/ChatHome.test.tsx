import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a> }))
vi.mock('@/components/admin/agent/AgentChatPanel', () => ({
  default: ({ before, aboveComposer, belowComposer, placeholder, approveWrapper }: any) => (
    <div data-testid="panel" data-placeholder={placeholder ?? ''} data-wrapped={String(!!approveWrapper)}>
      {before}
      {aboveComposer}
      {belowComposer}
    </div>
  ),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ RequireWrite: ({ children }: any) => <>{children}</> }))
let agent: any
vi.mock('@/contexts/AdminAgentContext', () => ({ useAdminAgent: () => agent }))

import ChatHome from '@/components/admin/home/ChatHome'

const view = (o: Record<string, unknown> = {}) =>
  render(<ChatHome before="Good morning, " name="Asha" after="" brief={<span>day line</span>} cards={<span>the cards</span>} extras={<span>the extras</span>} fallback={<span>the fallback</span>} {...o} />)

beforeEach(() => {
  agent = { chat: { conversationId: null, reset: vi.fn(), turns: [] }, enabled: true }
})

describe('ChatHome', () => {
  it('draws the greeting with the name apart, the day line, cards and extras around the chat', () => {
    view()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Good morning, Asha')
    expect(screen.getByText('Asha')).toHaveClass('bg-clip-text')
    expect(screen.getByText('day line').closest('p')).toHaveAttribute('data-tour', 'home.brief')
    expect(screen.getByText('the cards').parentElement).toHaveAttribute('data-tour', 'home.chips')
    expect(screen.getByText('the extras')).toBeInTheDocument()
    expect(screen.queryByText('the fallback')).toBeNull()
  })

  it('without the assistant shows the start content and the fallback, no chat', () => {
    view({ enabled: false })
    expect(screen.getByText('day line')).toBeInTheDocument()
    expect(screen.getByText('the fallback')).toBeInTheDocument()
    expect(screen.queryByTestId('panel')).toBeNull()
    expect(screen.queryByText('the cards')).toBeNull()
  })

  it('passes the box options to the chat: hint, no approval gate, no full-agent link', () => {
    agent.chat.turns = [{ role: 'user', content: 'hi' }]
    view({ box: { plain: true, fullHref: null, placeholder: 'Ask the platform' } })
    expect(screen.getByTestId('panel')).toHaveAttribute('data-placeholder', 'Ask the platform')
    expect(screen.getByTestId('panel')).toHaveAttribute('data-wrapped', 'false')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('keeps the admin defaults: link to the full agent and the write gate', () => {
    agent.chat.turns = [{ role: 'user', content: 'hi' }]
    view()
    expect(screen.getByTestId('panel')).toHaveAttribute('data-wrapped', 'true')
    expect(screen.getByRole('link')).toHaveAttribute('href', '/admin/agent')
  })
})
