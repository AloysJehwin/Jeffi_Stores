import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { useSupportChat } from '@/components/chat/useSupportChat'

const SID = '11111111-1111-4111-8111-111111111111'
const FIRST = '2026-12-01T10:00:00.000Z'
const NEXT = '2026-12-02T09:00:00.000Z'

describe("useSupportChat: the assistant's note an agent closed", () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    fetchMock = vi.fn<(...a: any[]) => any>(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (String(url).includes('/messages') ? { messages: [], session: { id: SID, handoffAt: FIRST }, lang: 'en', me: 'a1', noteClosedFor: FIRST } : {}),
    }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('comes with the chat, and a close is saved for this agent and this handover', async () => {
    const { result } = renderHook(() => useSupportChat({ sessionId: SID, role: 'admin' }))
    await waitFor(() => expect(result.current.noteClosedFor).toBe(FIRST))
    act(() => result.current.closeNote(NEXT))
    expect(result.current.noteClosedFor).toBe(NEXT)
    const call = fetchMock.mock.calls.find(c => c[0] === '/api/admin/support/preferences')!
    expect(call[1].method).toBe('PATCH')
    expect(JSON.parse(call[1].body)).toEqual({ noteClosed: { sessionId: SID, handoffAt: NEXT } })
  })

  it('a handover without a time is closed here only', async () => {
    const { result } = renderHook(() => useSupportChat({ sessionId: SID, role: 'admin' }))
    await waitFor(() => expect(result.current.noteClosedFor).toBe(FIRST))
    act(() => result.current.closeNote(null))
    expect(result.current.noteClosedFor).toBe('')
    expect(fetchMock.mock.calls.some(c => c[0] === '/api/admin/support/preferences')).toBe(false)
  })
})
