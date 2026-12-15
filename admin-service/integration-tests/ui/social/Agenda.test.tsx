import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/ui/IconButton', () => ({ default: ({ label, onClick }: any) => <button onClick={onClick}>{label}</button> }))
vi.mock('@/components/admin/channels/ui', () => ({
  Badge: ({ children }: any) => <span>{children}</span>,
  Empty: ({ msg }: any) => <div>{msg}</div>,
}))
vi.mock('@/components/admin/social/PostGroup', () => ({ default: () => <div>post-group</div> }))

import Agenda from '@/components/admin/social/Agenda'
import { dayKey } from '@/components/admin/social/shared'

const month = new Date(2026, 11, 1)
const post: any = { id: 'p1', group_id: null, platform: 'fb', caption: 'Hello world', title: null, status: 'pending', scheduled_at: new Date(2026, 11, 10, 10).toISOString() }

describe('Agenda', () => {
  it('lists a day with posts and opens one to its actions', () => {
    render(<Agenda month={month} byDay={new Map([[dayKey(new Date(2026, 11, 10)), [[post]]]])} onChange={vi.fn()} />)
    expect(screen.queryByText('No posts this month.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Hello world'))
    expect(screen.getByText('post-group')).toBeInTheDocument()
  })

  it('says so when the month is empty', () => {
    render(<Agenda month={month} byDay={new Map()} onChange={vi.fn()} />)
    expect(screen.getByText('No posts this month.')).toBeInTheDocument()
  })
})
