import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useAutosaveDraft } from '@/hooks/useAutosaveDraft'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('useAutosaveDraft: cancel', () => {
  it('forgets the edit that waits, and saves the next one again', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useAutosaveDraft<string>({ save }))
    act(() => result.current.trigger('sent already'))
    await act(() => result.current.cancel())
    expect(result.current.status).toBe('idle')
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(save).not.toHaveBeenCalled()
    act(() => result.current.trigger('a new one'))
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(save).toHaveBeenCalledWith('a new one', expect.anything())
  })

  it('waits for a save on the wire, so that nothing is written after it', async () => {
    let done = () => {}
    const save = vi.fn(() => new Promise<void>(resolve => (done = resolve)))
    const { result } = renderHook(() => useAutosaveDraft<string>({ save }))
    act(() => result.current.trigger('typed'))
    await act(() => vi.advanceTimersByTimeAsync(1500))
    const over = vi.fn()
    let cancelled = Promise.resolve()
    act(() => {
      cancelled = result.current.cancel().then(over)
    })
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(over).not.toHaveBeenCalled()
    await act(async () => {
      done()
      await cancelled
    })
    expect(over).toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(result.current.status).toBe('idle')
  })
})
