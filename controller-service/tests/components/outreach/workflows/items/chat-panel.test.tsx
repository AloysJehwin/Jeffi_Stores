import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import ChatPanel, { chatReply } from '@controller/components/outreach/workflows/items/ChatPanel'
import type { ExecuteResponse } from '@controller/lib/outreach/workflows/items/api-types'
import type { NodeRun } from '@controller/lib/outreach/workflows/items/types'

const run = (json: unknown): NodeRun => ({ startTime: 0, executionTime: 1, status: 'success', output: [[{ json } as never]], source: [] })
const res = (json: unknown, over: Partial<ExecuteResponse> = {}): ExecuteResponse => ({ status: 'completed', runData: { n: [run(json)] }, lastNodeId: 'n', logs: [], durationMs: 1, ...over })

afterEach(cleanup)

describe('chatReply', () => {
  it('picks output, text, answer, then message', () => {
    expect(chatReply(res({ output: 'a', text: 'b' }))).toEqual({ role: 'bot', text: 'a' })
    expect(chatReply(res({ text: 'b', answer: 'c' })).text).toBe('b')
    expect(chatReply(res({ answer: 'c', message: 'd' })).text).toBe('c')
    expect(chatReply(res({ message: 'd' })).text).toBe('d')
  })

  it('falls back to the item JSON', () => {
    expect(chatReply(res({ n: 1 }))).toEqual({ role: 'bot', text: '{"n":1}' })
  })

  it('returns an error for a failed run', () => {
    expect(chatReply(res({}, { status: 'failed', error: { message: 'boom' } }))).toEqual({ role: 'error', text: 'boom' })
  })
})

describe('ChatPanel', () => {
  const setup = (reply: ExecuteResponse | null = res({ output: 'hello back' })) => {
    const onSend = vi.fn(async () => reply)
    render(<ChatPanel onSend={onSend} running={false} onClose={vi.fn()} />)
    return onSend
  }
  const input = () => screen.getByTestId('chat-input') as HTMLTextAreaElement

  it('sends on Enter with the session id and shows the reply', async () => {
    const onSend = setup()
    fireEvent.change(input(), { target: { value: 'hi' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    await waitFor(() => expect(screen.getAllByTestId('chat-message')).toHaveLength(2))
    expect(onSend).toHaveBeenCalledWith({ sessionId: expect.any(String), chatInput: 'hi' })
    const [user, bot] = screen.getAllByTestId('chat-message')
    expect(user.dataset.role).toBe('user')
    expect(bot.dataset.role).toBe('bot')
    expect(bot.textContent).toBe('hello back')
  })

  it('keeps the user message and shows an error bubble when the run fails', async () => {
    setup(res({}, { status: 'failed', error: { message: 'boom' } }))
    fireEvent.change(input(), { target: { value: 'hi' } })
    fireEvent.click(screen.getByTestId('chat-send'))
    await waitFor(() => expect(screen.getAllByTestId('chat-message')).toHaveLength(2))
    expect(screen.getAllByTestId('chat-message')[1].dataset.role).toBe('error')
  })

  it('does not send on Shift+Enter or with empty input', () => {
    const onSend = setup()
    fireEvent.change(input(), { target: { value: 'hi' } })
    fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true })
    fireEvent.change(input(), { target: { value: '   ' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect((screen.getByTestId('chat-send') as HTMLButtonElement).disabled).toBe(true)
    expect(onSend).not.toHaveBeenCalled()
  })

  it('clears the list and changes the session id on New session', async () => {
    const onSend = setup()
    fireEvent.change(input(), { target: { value: 'one' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    await waitFor(() => expect(screen.getAllByTestId('chat-message')).toHaveLength(2))
    const first = (onSend.mock.calls[0] as unknown as [{ sessionId: string }])[0].sessionId
    fireEvent.click(screen.getByTestId('chat-new-session'))
    expect(screen.queryAllByTestId('chat-message')).toHaveLength(0)
    fireEvent.change(input(), { target: { value: 'two' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(2))
    expect((onSend.mock.calls[1] as unknown as [{ sessionId: string }])[0].sessionId).not.toBe(first)
  })
})
