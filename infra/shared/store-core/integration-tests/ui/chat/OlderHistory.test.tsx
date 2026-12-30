import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { JumpToLatest, OlderHistory } from '@/components/chat/OlderHistory'
import { useOlderHistory } from '@/components/chat/useOlderHistory'

const base = { sentinelRef: () => {}, loading: false, failed: false, load: () => {} }

describe('OlderHistory', () => {
  it('renders nothing once the start of the conversation is held', () => {
    const { container } = render(<OlderHistory {...base} hasMore={false} />)
    expect(container.innerHTML).toBe('')
  })

  it('offers a button that loads the page above', () => {
    const load = vi.fn()
    render(<OlderHistory {...base} load={load} hasMore />)
    fireEvent.click(screen.getByRole('button', { name: 'Load earlier messages' }))
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('shows a status row while loading and a retry after a failure', () => {
    const { rerender } = render(<OlderHistory {...base} loading hasMore />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading earlier messages…')
    const load = vi.fn()
    rerender(<OlderHistory {...base} failed load={load} hasMore />)
    fireEvent.click(screen.getByRole('button', { name: /Couldn't load earlier messages/ }))
    expect(load).toHaveBeenCalled()
  })
})

describe('JumpToLatest', () => {
  it('is hidden at the newest message and counts new ones otherwise', () => {
    const { rerender, container } = render(<JumpToLatest show={false} onClick={() => {}} />)
    expect(container.innerHTML).toBe('')
    const onClick = vi.fn()
    rerender(<JumpToLatest show onClick={onClick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest' }))
    expect(onClick).toHaveBeenCalled()
    rerender(<JumpToLatest show count={2} onClick={onClick} />)
    expect(screen.getByRole('button')).toHaveTextContent('2 new messages')
  })
})

describe('useOlderHistory', () => {
  const observers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = []
  afterEach(() => {
    observers.length = 0
    vi.unstubAllGlobals()
  })
  const stubObserver = () =>
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
          observers.push(cb)
        }
        observe() {}
        disconnect() {}
      }
    )

  function Harness({ loadOlder, hasMore = true, enabled = true }: { loadOlder: () => Promise<boolean>; hasMore?: boolean; enabled?: boolean }) {
    const box = useRef<HTMLDivElement>(null)
    const h = useOlderHistory({ scrollRef: box, firstKey: 'm1', hasMore, loadOlder, enabled, resetKey: 'c1' })
    return (
      <div ref={box}>
        <OlderHistory {...h} hasMore={hasMore} />
        <div data-history-key="m1">first</div>
      </div>
    )
  }

  it('loads the page above when the sentinel comes into range', async () => {
    stubObserver()
    const loadOlder = vi.fn().mockResolvedValue(true)
    render(<Harness loadOlder={loadOlder} />)
    await act(async () => observers.at(-1)?.([{ isIntersecting: true }]))
    expect(loadOlder).toHaveBeenCalledTimes(1)
  })

  it('waits for the newest page and stops when there is nothing above', async () => {
    stubObserver()
    const loadOlder = vi.fn().mockResolvedValue(true)
    const { rerender } = render(<Harness loadOlder={loadOlder} enabled={false} />)
    expect(observers).toHaveLength(0)
    rerender(<Harness loadOlder={loadOlder} hasMore={false} />)
    expect(observers).toHaveLength(0)
    expect(loadOlder).not.toHaveBeenCalled()
  })

  it('turns a failed page into a retry instead of looping', async () => {
    stubObserver()
    const loadOlder = vi.fn().mockRejectedValue(new Error('offline'))
    render(<Harness loadOlder={loadOlder} />)
    await act(async () => observers.at(-1)?.([{ isIntersecting: true }]))
    expect(screen.getByRole('button', { name: /Couldn't load earlier messages/ })).toBeInTheDocument()
    expect(loadOlder).toHaveBeenCalledTimes(1)
  })
})
