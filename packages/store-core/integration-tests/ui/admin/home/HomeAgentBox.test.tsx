import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a> }))
vi.mock('@/components/admin/agent/AgentChatPanel', () => ({
  default: ({ variant, showHistory, before, aboveComposer, belowComposer, empty, approveWrapper }: any) => (
    <div data-testid="panel" data-variant={variant} data-history={String(showHistory)} data-empty={String(empty)}>
      {before}
      {aboveComposer}
      {belowComposer}
      {approveWrapper(<span>approve-bar</span>)}
    </div>
  ),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ RequireWrite: ({ scope, children }: any) => <div data-scope={scope}>{children}</div> }))
let agent: any
vi.mock('@/contexts/AdminAgentContext', () => ({ useAdminAgent: () => agent }))

import HomeAgentBox from '@/components/admin/home/HomeAgentBox'

const box = () => <HomeAgentBox start={<span>start here</span>} cards={<span>cards here</span>} extras={<span>extras here</span>} />

beforeEach(() => {
  agent = { chat: { conversationId: null, reset: vi.fn(), turns: [] }, enabled: true }
})

describe('HomeAgentBox', () => {
  it('holds the shared chat in its home form, with the start content in its slots', () => {
    render(box())
    expect(screen.getByTestId('panel')).toHaveAttribute('data-variant', 'home')
    expect(screen.getByTestId('panel')).toHaveAttribute('data-history', 'false')
    for (const text of ['start here', 'cards here', 'extras here']) expect(screen.getByText(text)).toBeInTheDocument()
    expect(document.querySelector('[data-scope="agent:write"]')).not.toBeNull()
  })
  it('shows the start content and hides the header until the chat has messages', () => {
    const { container, rerender } = render(box())
    expect(screen.getByText('start here').closest('[aria-hidden]')).toHaveAttribute('aria-hidden', 'false')
    expect(screen.queryByRole('button', { name: 'New chat' })).toBeNull()
    agent = { ...agent, chat: { ...agent.chat, turns: [{ id: 't1' }] } }
    rerender(box())
    expect(screen.getByText('start here').closest('[aria-hidden]')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('cards here').closest('[aria-hidden]')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('extras here').closest('[aria-hidden]')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('button', { name: 'New chat' })).toBeInTheDocument()
    expect(container.querySelector('.invisible')).not.toBeNull()
  })
  it('starts a new chat from the header', () => {
    agent.chat.turns = [{ id: 't1' }]
    render(box())
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    expect(agent.chat.reset).toHaveBeenCalledTimes(1)
  })
  it('opens the full agent, on the open chat when there is one', () => {
    agent.chat.turns = [{ id: 't1' }]
    const { rerender } = render(box())
    expect(screen.getByRole('link', { name: 'Open full agent' })).toHaveAttribute('href', '/admin/agent')
    agent = { ...agent, chat: { ...agent.chat, conversationId: 'c1' } }
    rerender(box())
    expect(screen.getByRole('link', { name: 'Open full agent' })).toHaveAttribute('href', '/admin/agent?c=c1')
  })
})
