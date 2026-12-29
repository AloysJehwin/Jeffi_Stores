import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { ChannelListSkeleton, GoogleCardSkeleton, MeetingRowsSkeleton, MemberRowsSkeleton, MessageRowsSkeleton, TeamHubAppSkeleton } from '@/components/team-hub/TeamHubSkeletons'

afterEach(cleanup)

describe('TeamHubSkeletons', () => {
  it('TeamHubAppSkeleton is one busy status shaped like the chat app', () => {
    const { container } = render(<TeamHubAppSkeleton />)
    const root = screen.getByRole('status', { name: 'Loading Team hub' })
    expect(root.getAttribute('aria-busy')).toBe('true')
    expect(container.querySelectorAll('.sk').length).toBeGreaterThan(10)
  })

  it('parts honour their row counts and hide from assistive tech', () => {
    for (const [El, n] of [[ChannelListSkeleton, 3], [MessageRowsSkeleton, 2], [MeetingRowsSkeleton, 4], [MemberRowsSkeleton, 5]] as const) {
      const { container } = render(<El rows={n} />)
      expect(container.querySelectorAll('ul > li')).toHaveLength(n)
      expect(container.querySelector('ul')!.getAttribute('aria-hidden')).toBe('true')
      cleanup()
    }
    const { container } = render(<GoogleCardSkeleton />)
    expect(container.firstElementChild!.getAttribute('aria-hidden')).toBe('true')
  })
})
