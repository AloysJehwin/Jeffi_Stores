import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { toastStub, fakeEvents, stubFetch } from './_setup'
beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

import Composer, { mentionAt } from '@/components/team-hub/Composer'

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
    expect(calls[0].body).toEqual({ body: 'hello', threadRootId: 'r1', attachments: [] })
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

  it('attaches an uploaded file and sends it with the message', async () => {
    const calls = stubFetch([['POST /api/t/attachments', { attachment: { url: 'u', name: 'a.pdf', type: 'application/pdf', size: 3 } }, 201], ['POST /api/t/channels', { message: { id: 'm' } }]])
    render(<Composer apiBase="/api/t" channelId="c1" members={members} />)
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['abc'], 'a.pdf', { type: 'application/pdf' })] } })
    await screen.findByText('a.pdf')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(calls.at(-1)!.body.attachments).toHaveLength(1))
  })
})
