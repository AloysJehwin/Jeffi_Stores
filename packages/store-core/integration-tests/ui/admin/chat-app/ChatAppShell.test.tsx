import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ChatAppShell, ChatEmptyState, ChatListHeader } from '@/components/admin/chat-app/ChatAppShell'

const shell = (open: boolean, infoOpen = false) =>
  render(
    <ChatAppShell
      open={open}
      infoOpen={infoOpen}
      list={<ChatListHeader title="Support" subtitle="3 open" actions={<button type="button">New</button>} />}
      thread={<p>Thread</p>}
      empty={<ChatEmptyState icon={<span>i</span>} title="Pick a chat" body="Choose one on the left." />}
      info={<p>Info</p>}
    />
  )

describe('ChatAppShell', () => {
  it('shows the list and the empty state until a chat is open', () => {
    shell(false)
    expect(screen.getByText('Support')).toBeInTheDocument()
    expect(screen.getByText('3 open')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New' })).toBeInTheDocument()
    expect(screen.getByText('Pick a chat')).toBeInTheDocument()
    expect(screen.queryByText('Thread')).not.toBeInTheDocument()
    expect(screen.queryByText('Info')).not.toBeInTheDocument()
  })

  it('shows the thread and keeps the info pane hidden until it is toggled', () => {
    const { rerender } = shell(true)
    expect(screen.getByText('Thread')).toBeInTheDocument()
    expect(screen.getByText('Info').closest('aside')).toHaveClass('hidden')
    rerender(
      <ChatAppShell open infoOpen list={<p>List</p>} thread={<p>Thread</p>} empty={<p>Empty</p>} info={<p>Info</p>} />
    )
    expect(screen.getByText('Info').closest('aside')).toHaveClass('flex')
  })
})
