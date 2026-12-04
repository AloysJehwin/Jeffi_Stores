import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import PresenceBadge from '@/components/chat/PresenceBadge'

// isActive: lastSeen within PRESENCE_TTL_MS (45s) => "Online"; older => "Last seen"; null => "Not seen yet".

const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

describe('PresenceBadge', () => {
  it('shows "Online" for a recent heartbeat', () => {
    render(<PresenceBadge lastSeenAt={new Date().toISOString()} />)
    expect(screen.getByText('Online')).toBeInTheDocument()
  })

  it('shows when they were last there once the heartbeat is stale', () => {
    render(<PresenceBadge lastSeenAt={ago(10 * 60 * 1000)} />)
    expect(screen.getByText('Last seen 10m ago')).toBeInTheDocument()
  })

  it('says "just now" when they left under a minute ago', () => {
    render(<PresenceBadge lastSeenAt={ago(50 * 1000)} />)
    expect(screen.getByText('Last seen just now')).toBeInTheDocument()
  })

  it('shows "Not seen yet" when lastSeenAt is null', () => {
    render(<PresenceBadge lastSeenAt={null} />)
    expect(screen.getByText('Not seen yet')).toBeInTheDocument()
  })

  it('compact mode renders only a dot carrying the label via aria-label/title', () => {
    render(<PresenceBadge lastSeenAt={new Date().toISOString()} compact />)
    expect(screen.queryByText('Online')).toBeNull()
    expect(screen.getByLabelText('Online')).toBeInTheDocument()
  })
})
