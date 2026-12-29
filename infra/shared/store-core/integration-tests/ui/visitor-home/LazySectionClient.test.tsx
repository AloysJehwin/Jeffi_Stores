import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { LAZY_BATCH_MAX, LazySection, LazySections, sectionBatcher } from '@/components/visitor/home/LazySectionClient'

// An IntersectionObserver the test drives: show(id) brings that section's placeholder near the viewport.
type Obs = { cb: IntersectionObserverCallback; els: Element[]; margin?: string }
let observers: Obs[] = []
class FakeObserver {
  o: Obs
  constructor(cb: IntersectionObserverCallback, opts?: IntersectionObserverInit) {
    this.o = { cb, els: [], margin: opts?.rootMargin }
    observers.push(this.o)
  }
  observe(el: Element) {
    this.o.els.push(el)
  }
  disconnect() {
    this.o.els = []
  }
  unobserve() {}
}
const show = (id: string) =>
  act(() => {
    for (const o of observers) for (const el of o.els) if (el.getAttribute('data-lazy-section') === id) o.cb([{ isIntersecting: true, target: el } as any], o as any)
  })

const page = (load: any, ids: string[]) =>
  render(
    <LazySections load={load}>
      {ids.map(id => (
        <LazySection key={id} id={id} type="about">
          <p>placeholder {id}</p>
        </LazySection>
      ))}
    </LazySections>
  )

describe('LazySection', () => {
  beforeEach(() => {
    observers = []
    vi.stubGlobal('IntersectionObserver', FakeObserver)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('keeps its placeholder until near the viewport, then one call loads the sections that came near together', async () => {
    const load = vi.fn(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, <p key={id}>section {id}</p>])))
    page(load, ['a', 'b', 'c'])
    expect(screen.getByText('placeholder a')).toBeInTheDocument()
    expect(observers[0].margin).toBe('100% 0px')
    expect(load).not.toHaveBeenCalled()
    show('a')
    show('b')
    expect(await screen.findByText('section a')).toBeInTheDocument()
    expect(screen.getByText('section b')).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledWith(['a', 'b'])
    // Not scrolled to yet.
    expect(screen.getByText('placeholder c')).toBeInTheDocument()
  })

  it('draws nothing for a section the loader leaves out or that throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Boom = () => {
      throw new Error('boom')
    }
    page(vi.fn(async () => ({ a: <Boom /> })), ['a', 'b'])
    show('a')
    show('b')
    await waitFor(() => expect(screen.queryByText(/placeholder/)).toBeNull())
    expect(console.error).toHaveBeenCalledWith('[home] section failed', 'about', expect.any(Error))
  })

  it('draws nothing for the sections of a call that fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { container } = page(vi.fn(async () => Promise.reject(new Error('offline'))), ['a'])
    show('a')
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
})

describe('sectionBatcher', () => {
  it(`asks for at most ${LAZY_BATCH_MAX} sections a call, each once`, async () => {
    const load = vi.fn(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, id])))
    const request = sectionBatcher(load)
    const ids = Array.from({ length: LAZY_BATCH_MAX + 2 }, (_, i) => `s${i}`)
    const got = await Promise.all([...ids, 's0'].map(request))
    expect(got).toEqual([...ids, 's0'])
    expect(load.mock.calls.map(c => c[0])).toEqual([ids.slice(0, LAZY_BATCH_MAX), ids.slice(LAZY_BATCH_MAX)])
  })
})
