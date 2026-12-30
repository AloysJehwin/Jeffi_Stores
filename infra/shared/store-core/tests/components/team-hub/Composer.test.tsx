import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
import { stubXhr, attachment } from './_xhr'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import { AdminScopesProvider } from '@/contexts/AdminScopesContext'
import Composer, { hashAt, mentionAt } from '@/components/team-hub/Composer'

const members = [{ adminId: 'a2', name: 'Asha Rao' }, { adminId: 'a3', name: 'Dev Kumar' }]

describe('mentionAt', () => {
  it('finds the word after an @ at the caret', () => {
    expect(mentionAt('hi @as', 6)).toEqual({ start: 3, query: 'as' })
    expect(mentionAt('mail me@as', 10)).toBeNull()
    expect(mentionAt('hi @as there', 12)).toBeNull()
  })
})

describe('Composer', () => {
  it('opens a mention list on @ and inserts the name with the keyboard', () => {
    stubFetch([])
    render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    const box = screen.getByLabelText('Message') as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'hi @as', selectionStart: 6 } })
    expect(screen.getByRole('listbox', { name: 'Mention a teammate' })).toBeTruthy()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(box.value).toBe('hi @Asha Rao ')
  })

  it('closes the list on Escape and moves with the arrows', () => {
    stubFetch([])
    render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    const box = screen.getByLabelText('Message')
    fireEvent.change(box, { target: { value: '@', selectionStart: 1 } })
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('sends on Enter, clears the box and reports the message; Shift+Enter does not send', async () => {
    const calls = stubFetch([['POST /api/t/channels/c1/messages', { message: { id: 'm1' } }]])
    const onPosted = vi.fn()
    render(<Composer apiBase="/api/t" channelId="c1" members={members} threadRootId="r1" onPosted={onPosted} />)
    const box = screen.getByLabelText('Message') as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'hello' } })
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(calls).toHaveLength(0)
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() => expect(onPosted).toHaveBeenCalledWith({ id: 'm1' }))
    expect(calls[0].body).toEqual({ body: 'hello', threadRootId: 'r1', attachments: [], records: [] })
    expect(box.value).toBe('')
  })

  it('shows the server error and keeps the text', async () => {
    stubFetch([['POST', { error: 'Channel not found' }, 404]])
    render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    const box = screen.getByLabelText('Message') as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(toastStub.error).toHaveBeenCalledWith('Channel not found'))
    expect(box.value).toBe('x')
  })

  it('shows upload progress, blocks Send until it ends, then sends the key', async () => {
    const xhrs = stubXhr()
    const calls = stubFetch([['POST /api/t/channels', { message: { id: 'm' } }]])
    render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['abc'], 'a.pdf', { type: 'application/pdf' })] } })
    expect(await screen.findByText('a.pdf')).toBeTruthy()
    expect(xhrs[0].url).toBe('/api/t/attachments')
    expect(xhrs[0].sent.get('file').name).toBe('a.pdf')
    act(() => xhrs[0].progress(1, 2))
    expect(screen.getByRole('progressbar', { name: 'Uploading a.pdf' }).getAttribute('aria-valuenow')).toBe('50')
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    act(() => xhrs[0].respond(201, { attachment: attachment() }))
    await waitFor(() => expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(calls.at(-1)!.body.attachments).toEqual([{ key: 'team-hub/a1/u1.pdf', name: 'a.pdf' }]))
  })

  it('cancelling an upload aborts the request and clears the tray', async () => {
    const xhrs = stubXhr()
    stubFetch([])
    render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['abc'], 'b.pdf', { type: 'application/pdf' })] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel upload of b.pdf' }))
    expect(xhrs[0].aborted).toBe(true)
    await waitFor(() => expect(screen.queryByText('b.pdf')).toBeNull())
    expect(toastStub.error).not.toHaveBeenCalled()
  })

  it('refuses a file the server would refuse, at once', () => {
    const xhrs = stubXhr()
    stubFetch([])
    render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'run.exe', { type: 'application/x-msdownload' })] } })
    expect(toastStub.error).toHaveBeenCalledWith(expect.stringContaining("run.exe"))
    expect(xhrs).toHaveLength(0)
  })

  it('shows the server error for a failed upload', async () => {
    const xhrs = stubXhr()
    stubFetch([])
    render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['abc'], 'c.pdf', { type: 'application/pdf' })] } })
    await screen.findByText('c.pdf')
    act(() => xhrs[0].respond(400, { error: "That file doesn't look like a PDF" }))
    await waitFor(() => expect(toastStub.error).toHaveBeenCalledWith("That file doesn't look like a PDF"))
  })

  it('takes pasted files', async () => {
    const xhrs = stubXhr()
    stubFetch([])
    render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    fireEvent.paste(screen.getByLabelText('Message'), { clipboardData: { files: [new File(['abc'], 'p.png', { type: 'image/png' })] } })
    await waitFor(() => expect(xhrs).toHaveLength(1))
  })

  it('takes files handed over from a drop on the pane', async () => {
    const xhrs = stubXhr()
    stubFetch([])
    const { rerender } = render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    rerender(<Composer apiBase="/api/t" channelId="c1" members={members} incoming={{ files: [new File(['abc'], 'd.pdf', { type: 'application/pdf' })] }} />)
    await waitFor(() => expect(xhrs).toHaveLength(1))
  })

  it('# searches records inline; picking one leaves a chip and nothing of it in the body', async () => {
    const calls = stubFetch([
      ['GET /api/t/records/search', { hits: [{ kind: 'order', id: '11111111-1111-4111-8111-111111111111', title: 'Order #1042', subtitle: 'Asha' }] }],
      ['POST /api/t/channels/c1/messages', { message: { id: 'm' } }],
    ])
    render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    const box = screen.getByLabelText('Message') as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: '#1042', selectionStart: 5 } })
    expect(await screen.findByRole('option', { name: /Order #1042/ })).toBeTruthy()
    expect(calls.some(c => c.url.includes('records/search?q=1042'))).toBe(true)
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(box.value).toBe('')
    expect(screen.getByRole('button', { name: 'Remove Order #1042' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(calls.at(-1)!.body).toEqual({ body: '', threadRootId: null, attachments: [], records: [{ kind: 'order', id: '11111111-1111-4111-8111-111111111111' }] }))
  })

  it('opens the share popup from the link button and lands a pick in the pending tray', async () => {
    stubFetch([['GET /api/t/team-hub/records/search', { hits: [{ kind: 'customer', id: 'c-1', title: 'Asha Rao', subtitle: null }] }]])
    render(
      <AdminScopesProvider role="staff" scopes={[]}>
        <Composer apiBase="/api/t/team-hub" channelId="c1" members={members} />
      </AdminScopesProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Share a record' }))
    expect(screen.getByRole('dialog', { name: 'Share a record' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Search records'), { target: { value: 'asha' } })
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Asha Rao' }))
    fireEvent.click(screen.getByRole('button', { name: 'Share 1' }))
    expect(screen.queryByRole('dialog', { name: 'Share a record' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Asha Rao' }))
    expect(screen.queryByRole('button', { name: 'Remove Asha Rao' })).toBeNull()
  })
})

describe('hashAt', () => {
  it('finds the word after a # at the caret', () => {
    expect(hashAt('see #10', 7)).toEqual({ start: 4, query: '10' })
    expect(hashAt('a#10', 4)).toBeNull()
  })
})
