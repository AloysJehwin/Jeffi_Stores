import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/ai-client', () => ({ aiChat: vi.fn() }))

import { amountsIn, guardReply } from '@/lib/support/wa-ai/reply'

describe('amountsIn', () => {
  it('finds rupee amounts in the usual spellings', () => {
    expect(amountsIn('₹250 and Rs. 1,250.50 and INR 99 and 40 rs and 15/-')).toEqual([250, 1250.5, 99, 40, 15])
  })

  it('ignores quantities and sizes', () => {
    expect(amountsIn('2 kg, 110 g, 13 mm, order 1234')).toEqual([])
  })
})

describe('guardReply (price guard)', () => {
  it('keeps a reply whose prices are the catalog prices', () => {
    const r = guardReply('Claw hammer 110 g is ₹250. In stock!', [250])
    expect(r).toEqual({ text: 'Claw hammer 110 g is ₹250. In stock!', dropped: 0 })
  })

  it('drops the sentences with an amount that is not a matched price', () => {
    const r = guardReply('Claw hammer 110 g is ₹250. I can do it for ₹200 today. It is in stock.', [250])
    expect(r.text).toBe('Claw hammer 110 g is ₹250. It is in stock.')
    expect(r.dropped).toBe(1)
  })

  it('compares to the paisa and allows an order total', () => {
    expect(guardReply('Total ₹1,299.00', [1299]).dropped).toBe(0)
    expect(guardReply('Total ₹1,299.50', [1299]).dropped).toBe(1)
  })

  it('empties a reply that only invents a price', () => {
    expect(guardReply('Special price Rs 99 only', []).text).toBe('')
  })

  it('drops links that are not the catalog links, keeps line breaks', () => {
    const r = guardReply('Here you go:\nhttps://shop.test/products/hammer\nhttps://evil.test/pay', [], ['https://shop.test/products/hammer'])
    expect(r.text).toBe('Here you go:\nhttps://shop.test/products/hammer')
    expect(r.dropped).toBe(1)
  })

  it('drops discounts and offers the catalog never gave', () => {
    expect(guardReply('It is ₹250. Get 10% off if you order today.', [250]).text).toBe('It is ₹250.')
    expect(guardReply('₹250 मात्र। आज 50 रुपये की छूट।', [250]).dropped).toBeGreaterThan(0)
  })
})
