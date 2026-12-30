import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { Wa, chat, json } from './fixtures'

const scope = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => scope.canWrite }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
vi.mock('@/components/admin/support/SupportOpsPanel', () => ({ default: () => <div>ops panel</div> }))

import WaInfoPane from '@/components/admin/whatsapp/app/info/WaInfoPane'
import WaMediaTab from '@/components/admin/whatsapp/app/info/WaMediaTab'
import BlockContact from '@/components/admin/whatsapp/app/info/BlockContact'

const att = (id: string, kind: string, name: string) => ({ id, kind, mime: kind === 'image' ? 'image/jpeg' : 'application/pdf', name, size: 2048, width: null, height: null, duration: null, url: `/api/x/${id}`, thumbUrl: kind === 'image' ? `/api/x/${id}/t` : null })
const item = (id: string, attachment: any, link: string | null = null) => ({ messageId: `m-${id}`, at: '2026-01-02T10:00:00Z', sender: 'customer', attachment, link, text: '' })

const fetchMock = vi.fn()
const get = (frag: string) => fetchMock.mock.calls.filter(([u]) => String(u).includes(frag))
beforeEach(() => {
  scope.canWrite = true
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

describe('WaMediaTab', () => {
  it('loads media as a grid, pages with Load more, and opens the viewer', async () => {
    fetchMock.mockImplementation((u: string) =>
      String(u).includes('before=') ? json({ items: [item('3', att('a3', 'image', 'c.jpg'))], nextBefore: null }) : json({ items: [item('1', att('a1', 'image', 'a.jpg')), item('2', att('a2', 'image', 'b.jpg'))], nextBefore: '2026-01-02T09:00:00.000Z' })
    )
    render(<WaMediaTab chatId="s1" />)
    expect(await screen.findByLabelText('View a.jpg')).toBeTruthy()
    expect(get('/chats/s1/media?kind=media')).toHaveLength(1)
    fireEvent.click(screen.getByText('Load more'))
    expect(await screen.findByLabelText('View c.jpg')).toBeTruthy()
    expect(String(get('before=')[0][0])).toContain('before=2026-01-02T09%3A00%3A00.000Z')
    expect(screen.queryByText('Load more')).toBeNull()
    fireEvent.click(screen.getByLabelText('View b.jpg'))
    expect(screen.getByRole('dialog', { name: 'b.jpg' })).toBeTruthy()
    expect(screen.getByText('2 / 3')).toBeTruthy()
  })

  it('shows docs with a download link and links as rows, fetching each tab once', async () => {
    fetchMock.mockImplementation((u: string) =>
      String(u).includes('kind=docs') ? json({ items: [item('d', att('d1', 'pdf', 'quote.pdf'))], nextBefore: null }) : String(u).includes('kind=links') ? json({ items: [item('l', null, 'https://example.com/x')], nextBefore: null }) : json({ items: [], nextBefore: null })
    )
    render(<WaMediaTab chatId="s1" />)
    expect(await screen.findByText('No photos or videos yet.')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Docs' }))
    expect((await screen.findByLabelText('Download quote.pdf')).getAttribute('href')).toBe('/api/x/d1?download=1')
    fireEvent.click(screen.getByRole('tab', { name: 'Links' }))
    expect((await screen.findByText('https://example.com/x')).getAttribute('href')).toBe('https://example.com/x')
    fireEvent.click(screen.getByRole('tab', { name: 'Docs' }))
    expect(get('kind=docs')).toHaveLength(1)
  })

  it('shows the error when loading fails', async () => {
    fetchMock.mockImplementation(() => json({ error: 'Nope' }, 500))
    render(<WaMediaTab chatId="s1" />)
    expect((await screen.findByRole('alert')).textContent).toBe('Nope')
  })

  it('stays closed in the info pane until opened', async () => {
    fetchMock.mockImplementation(() => json({ items: [], nextBefore: null }))
    render(<Wa><WaInfoPane chat={chat({ id: 's1' })} onClose={vi.fn()} onChatChange={vi.fn()} /></Wa>)
    expect(get('/media')).toHaveLength(0)
    fireEvent.click(screen.getByText('Media, docs and links'))
    await waitFor(() => expect(get('/media')).toHaveLength(1))
  })
})

describe('BlockContact', () => {
  it('confirms inline, POSTs the block and reports the updated chat', async () => {
    const c = chat({ id: 's1' })
    fetchMock.mockImplementation(() => json({ chat: { ...c, blocked: true } }))
    const onChatChange = vi.fn()
    render(<BlockContact chat={c} onChatChange={onChatChange} />)
    fireEvent.click(screen.getByText('Block contact'))
    expect(screen.getByText(/Block this contact\?/)).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Yes, block'))
    await waitFor(() => expect(onChatChange).toHaveBeenCalledWith(expect.objectContaining({ blocked: true })))
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/whatsapp/chats/s1/block')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ blocked: true })
  })

  it('unblocks a blocked contact and can back out', async () => {
    const c = chat({ id: 's1', blocked: true })
    fetchMock.mockImplementation(() => json({ chat: { ...c, blocked: false } }))
    const onChatChange = vi.fn()
    render(<BlockContact chat={c} onChatChange={onChatChange} />)
    fireEvent.click(screen.getByText('Unblock contact'))
    fireEvent.click(screen.getByText('Cancel'))
    expect(screen.getByText('Unblock contact')).toBeTruthy()
    fireEvent.click(screen.getByText('Unblock contact'))
    fireEvent.click(screen.getByText('Yes, unblock'))
    await waitFor(() => expect(onChatChange).toHaveBeenCalledWith(expect.objectContaining({ blocked: false })))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ blocked: false })
  })

  it('offers nothing without write access, only a note when blocked', () => {
    scope.canWrite = false
    const { container, rerender } = render(<BlockContact chat={chat({ id: 's1' })} onChatChange={vi.fn()} />)
    expect(container.textContent).toBe('')
    rerender(<BlockContact chat={chat({ id: 's1', blocked: true })} onChatChange={vi.fn()} />)
    expect(screen.getByText('This contact is blocked.')).toBeTruthy()
  })
})
