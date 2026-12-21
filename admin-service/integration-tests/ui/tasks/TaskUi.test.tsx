import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import { Avatar, IssueKey, PriorityIcon, StatusPill, TypeIcon, minutesLabel, parseDuration } from '@admin/app/(admin)/admin/tasks/_components/ui'

describe('task ui pieces', () => {
  it('names type and priority icons for screen readers', () => {
    render(
      <>
        <TypeIcon type="bug" />
        <PriorityIcon priority="urgent" />
      </>
    )
    expect(screen.getByRole('img', { name: 'Bug' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Urgent' })).toBeTruthy()
  })

  it('shows a built-in status by key and an own status by name', () => {
    const { rerender } = render(<StatusPill status={{ key: 'in_progress', name: null }} category="in_progress" />)
    expect(screen.getByText('In progress')).toBeTruthy()
    rerender(<StatusPill status={{ key: null, name: 'Waiting on supplier' }} category="todo" />)
    expect(screen.getByText('Waiting on supplier')).toBeTruthy()
  })

  it('draws initials, or a placeholder when unassigned', () => {
    const { rerender } = render(<Avatar person={{ id: 'a1', name: 'Asha Rao' }} />)
    expect(screen.getByTitle('Asha Rao').textContent).toBe('AR')
    rerender(<Avatar person={null} />)
    expect(screen.getByTitle('Unassigned')).toBeTruthy()
  })

  it('opens the side panel on a plain click and keeps the link for new tabs', () => {
    const onOpen = vi.fn()
    render(<IssueKey issueKey="OPS-42" onOpen={onOpen} />)
    const link = screen.getByText('OPS-42')
    expect(link.getAttribute('href')).toBe('/admin/tasks/OPS-42')
    fireEvent.click(link)
    expect(onOpen).toHaveBeenCalledTimes(1)
    fireEvent.click(link, { metaKey: true })
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('reads and writes durations in 8-hour days', () => {
    expect(parseDuration('1d 2h 30m')).toBe(630)
    expect(parseDuration('90')).toBe(90)
    expect(parseDuration('1.5h')).toBe(90)
    expect(parseDuration('soon')).toBeNull()
    expect(minutesLabel(630)).toBe('1d 2h 30m')
    expect(minutesLabel(0)).toBe('0m')
  })
})
