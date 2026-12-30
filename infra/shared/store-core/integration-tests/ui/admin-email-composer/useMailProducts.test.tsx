import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

import { useMailProducts } from '@/components/admin/email-composer/useMailProducts'

const item = (name: string) => ({ name, slug: name, amount: 10 })
const fetchMock = vi.fn()
const asked = () => fetchMock.mock.calls.map(([url]) => url)
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

describe('useMailProducts', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    fetchMock.mockReset().mockResolvedValue({ json: async () => ({ items: 'abcdefgh'.split('').map(item) }) })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.useRealTimers())

  it('asks for the featured ones at first, six at most, and only while it is on', async () => {
    const { result, rerender } = renderHook(({ on }) => useMailProducts('', on), { initialProps: { on: false } })
    await wait(1)
    expect(asked()).toEqual([])
    rerender({ on: true })
    await wait(1)
    expect(asked()).toEqual(['/api/admin/mailer/products?featured=1'])
    expect(result.current.products.map(p => p.name).join('')).toBe('abcdef')
    expect(result.current.loading).toBe(false)
  })

  it('searches once the typing stops and keeps the answer to what is typed now', async () => {
    let late!: (v: unknown) => void
    fetchMock.mockImplementation((url: string) =>
      url.endsWith('q=mug') ? new Promise(resolve => (late = resolve)) : Promise.resolve({ json: async () => ({ items: [item('mug & cup')] }) })
    )
    const { result, rerender } = renderHook(({ q }) => useMailProducts(q, true), { initialProps: { q: 'mu' } })
    await wait(200)
    rerender({ q: 'mug' })
    await wait(300)
    rerender({ q: 'mug & cup' })
    await wait(300)
    expect(asked()).toEqual(['/api/admin/mailer/products?q=mug', '/api/admin/mailer/products?q=mug+%26+cup'])
    await act(async () => late({ json: async () => ({ items: [item('mug')] }) }))
    expect(result.current.products.map(p => p.name)).toEqual(['mug & cup'])
  })

  it('has none after a refusal', async () => {
    fetchMock.mockResolvedValue({ json: async () => ({ error: 'Forbidden' }) })
    const { result } = renderHook(() => useMailProducts('mug', true))
    await wait(300)
    expect(result.current).toEqual({ products: [], loading: false })
    fetchMock.mockRejectedValue(new Error('offline'))
    const other = renderHook(() => useMailProducts('cup', true))
    await wait(300)
    expect(other.result.current).toEqual({ products: [], loading: false })
  })
})
