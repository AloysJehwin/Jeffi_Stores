import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

let phone = false
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region: store.region }) }))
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

  it("an Indian store's month starts on Monday, any other's as its country's calendars do", async () => {
    const week = async (country: string) => {
      store.region = { country, isIndia: country === 'IN' }
      const { container, unmount } = render(<Calendar reloadKey={0} />)
      await waitFor(() => expect(container.querySelector('.grid-cols-7')).toBeTruthy())
      const name = container.querySelector('.grid-cols-7')!.firstElementChild!.textContent!
      const from = new URLSearchParams(apiMock.mock.calls.at(-1)![0].split('?')[1]).get('from')!
      unmount()
      return [name.slice(0, 3), new Date(from).getDay()]
    }
    expect(await week('IN')).toEqual(['Mon', 1])
    expect(await week('DE')).toEqual(['Mon', 1])
    expect(await week('US')).toEqual(['Sun', 0])
    expect(await week('EG')).toEqual(['Sat', 6])
    store.region = undefined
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
