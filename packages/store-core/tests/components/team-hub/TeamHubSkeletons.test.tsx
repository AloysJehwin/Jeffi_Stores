import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { ChatSkeleton, MeetingsSkeleton, MembersSkeleton, ThreadSkeleton, ChannelListSkeleton } from '@/components/team-hub/TeamHubSkeletons'

afterEach(cleanup)

describe('TeamHubSkeletons', () => {
  it('ChatSkeleton is a busy status with the channel column and thread', () => {
    const { container } = render(<ChatSkeleton />)
    const root = screen.getByRole('status', { name: 'Loading chat' })
    expect(root.getAttribute('aria-busy')).toBe('true')
    expect(container.querySelectorAll('.sk').length).toBeGreaterThan(10)
  })

  it('MeetingsSkeleton keeps the real section heading', () => {
    render(<MeetingsSkeleton />)
    expect(screen.getByRole('status', { name: 'Loading meetings' })).toBeTruthy()
    expect(screen.getByText('Upcoming meetings')).toBeTruthy()
  })

  it('MembersSkeleton renders search and rows', () => {
    const { container } = render(<MembersSkeleton />)
    expect(screen.getByRole('status', { name: 'Loading members' })).toBeTruthy()
    expect(container.querySelectorAll('li')).toHaveLength(6)
  })

  it('parts honour their row counts and hide from assistive tech', () => {
    const a = render(<ChannelListSkeleton rows={3} />)
    expect(a.container.querySelectorAll('li')).toHaveLength(3)
    expect(a.container.querySelector('ul')!.getAttribute('aria-hidden')).toBe('true')
    cleanup()
    const b = render(<ThreadSkeleton rows={2} />)
    expect(b.container.querySelectorAll('ul > li')).toHaveLength(2)
  })
})
