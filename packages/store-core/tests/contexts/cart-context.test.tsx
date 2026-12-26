import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, render } from '@testing-library/react'

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: { gstEnabled: true } }) }))

import { CartProvider, useCart } from '@/contexts/CartContext'

let cart: ReturnType<typeof useCart>
const Probe = () => ((cart = useCart()), null)

/** Adds one of p1 while the server gives this answer. */
async function add(body: unknown, status = 200) {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === 'POST' ? body : { items: [] }), { status: init?.method === 'POST' ? status : 200 })))
  await act(async () => void render(<CartProvider><Probe /></CartProvider>))
  let answer: unknown
  await act(async () => {
    answer = await cart.addToCart('p1').catch((e: Error) => e.message)
  })
  return answer
}

afterEach(() => vi.unstubAllGlobals())

describe('addToCart', () => {
  it('hands back what the server put in', async () => {
    const unit = { unit: 'pack', display_label: 'Pack of 4', dimension: 'count' }
    expect(await add({ quantity: '5.000', added: 5, unit })).toEqual({ quantity: 5, unit })
    expect(await add({ quantity: '1.000', added: 1, unit: null })).toEqual({ quantity: 1, unit: null })
  })

  it('throws the reason the server gives', async () => {
    expect(await add({ error: 'Out of stock' }, 409)).toBe('Out of stock')
  })
})
