import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

let phone = false
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => phone }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  Badge: ({ children }: any) => <span>{children}</span>,
  Empty: ({ msg }: any) => <div>{msg}</div>,
  Section: ({ title, action, children }: any) => <section><h3>{title}</h3>{action}{children}</section>,
}))
vi.mock('@/components/ui/IconButton', () => ({ default: ({ label, onClick }: any) => <button onClick={onClick}>{label}</button> }))
vi.mock('@/components/admin/export/ExportButton', () => ({ ExportButton: () => <div>export</div> }))
vi.mock('@/components/admin/social/PostGroup', () => ({ default: () => <div>post-group</div> }))
vi.mock('@/components/admin/social/Agenda', () => ({ default: () => <div>agenda</div> }))
vi.mock('@/components/admin/social/loading-parts', () => ({ CalendarGridLoading: () => <div>grid-loading</div> }))

import Calendar from '@/components/admin/social/Calendar'

const post: any = { id: 'p1', group_id: null, platform: 'fb', caption: 'Hi', title: null, status: 'pending', scheduled_at: new Date().toISOString() }

beforeEach(() => {
  phone = false
  apiMock.mockResolvedValue({ ok: true, data: { posts: [post] } })
})

describe('Calendar', () => {
  it('loads the month and switches to the list', async () => {
    render(<Calendar reloadKey={0} />)
    expect(screen.getByText('grid-loading')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'List' }))
    expect(await screen.findByText('post-group')).toBeInTheDocument()
    expect(apiMock.mock.calls[0][0]).toMatch(/^\/api\/admin\/social-posts\?/)
  })

  it('uses the agenda on a phone', async () => {
    phone = true
    render(<Calendar reloadKey={0} />)
    expect(await screen.findByText('agenda')).toBeInTheDocument()
  })

  it('shows the load error', async () => {
    apiMock.mockResolvedValue({ ok: false, data: { error: 'Boom' } })
    render(<Calendar reloadKey={0} />)
    expect(await screen.findByText('Boom')).toBeInTheDocument()
  })
})
