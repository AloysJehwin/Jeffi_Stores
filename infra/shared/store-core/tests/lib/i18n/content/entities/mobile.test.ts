import { describe, it, expect, vi } from 'vitest'

vi.mock('react', async () => ({ ...(await vi.importActual<any>('react')), cache: (fn: any) => fn }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn() }))

import { applyTranslations } from '@/lib/i18n/content/overlay'
import { ORDER_ITEM } from '@/lib/i18n/content/entities/mobile'

const key = (e: string, id: string, f: string) => `${e}\u0000${id}\u0000${f}`
const found = new Map([[key('product', 'p1', 'name'), 'हथौड़ा']])

describe('order line preset', () => {
  it('names order lines by product_id into product_name', () => {
    const [item] = applyTranslations([{ id: 'oi1', product_id: 'p1', product_name: 'Hammer', price: 250 }], ORDER_ITEM, found)
    expect(item).toEqual({ id: 'oi1', product_id: 'p1', product_name: 'हथौड़ा', price: 250 })
  })

  it('keeps the stored name of a product with no translation', () => {
    const [item] = applyTranslations([{ id: 'oi2', product_id: 'p9', product_name: 'Nails' }], ORDER_ITEM, found)
    expect(item.product_name).toBe('Nails')
  })
})
