import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react'
import NavBadge from '@/components/admin/NavBadge'

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('NavBadge', () => {
  it('shows the unread count from the chats endpoint', async () => {
    const f = vi.fn((_url: string) => json({ counts: { unread: 3 } }))
    vi.stubGlobal('fetch', f)
    render(<NavBadge kind="whatsapp" />)
    expect(await screen.findByText('3')).toBeTruthy()
    expect(f.mock.calls[0][0]).toBe('/api/admin/whatsapp/chats?filter=unread&limit=1')
  })

  it('refetches when the window regains focus', async () => {
    const f = vi.fn((_url: string) => json({ counts: { unread: 1 } }))
    vi.stubGlobal('fetch', f)
    render(<NavBadge kind="whatsapp" />)
    await screen.findByText('1')
    fireEvent.focus(window)
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2))
  })

  it('is hidden at zero and on 403', async () => {
    const f = vi.fn((_url: string) => json({ counts: { unread: 0 } }))
    vi.stubGlobal('fetch', f)
    const { container, unmount } = render(<NavBadge kind="whatsapp" />)
    await waitFor(() => expect(f).toHaveBeenCalled())
    expect(container.innerHTML).toBe('')
    unmount()
    const g = vi.fn(() => json({ error: 'no' }, 403))
    vi.stubGlobal('fetch', g)
    const r = render(<NavBadge kind="whatsapp" />)
    await waitFor(() => expect(g).toHaveBeenCalled())
    expect(r.container.innerHTML).toBe('')
  })

  it('caps big counts', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ counts: { unread: 250 } })))
    render(<NavBadge kind="whatsapp" />)
    expect(await screen.findByText('99+')).toBeTruthy()
  })
})
