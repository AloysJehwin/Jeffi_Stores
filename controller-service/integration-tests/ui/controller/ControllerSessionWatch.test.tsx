import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act } from '@testing-library/react'
import ControllerSessionWatch from '@controller/components/controller/ControllerSessionWatch'

describe('ControllerSessionWatch', () => {
  const assign = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    assign.mockReset()
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, pathname: '/team', search: '?tab=grants', assign } })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('sends the tab to sign-in once the session has ended', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({ status: 200 }).mockResolvedValueOnce({ status: 401 })
    vi.stubGlobal('fetch', fetchMock)
    render(<ControllerSessionWatch intervalMs={1000} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(assign).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(fetchMock).toHaveBeenCalledWith('/api/controller/auth/session', expect.objectContaining({ cache: 'no-store' }))
    expect(assign).toHaveBeenCalledWith('/login?next=' + encodeURIComponent('/team?tab=grants'))
  })

  it('checks again when the tab regains focus, and ignores network errors', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'))
    vi.stubGlobal('fetch', fetchMock)
    render(<ControllerSessionWatch intervalMs={60_000} />)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(assign).not.toHaveBeenCalled()
  })
})
