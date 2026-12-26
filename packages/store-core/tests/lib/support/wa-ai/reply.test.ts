import { describe, it, expect, vi } from 'vitest'

const { storeLocaleForPrompt } = vi.hoisted(() => ({ storeLocaleForPrompt: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: vi.fn() }))
vi.mock('@/lib/catalog/brand', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/catalog/brand')>()), storeLocaleForPrompt }))

import { INDIA_REGION } from '@jeffi/i18n'
import { promptLocale } from '@/lib/catalog/brand'
import { aiChat } from '@/lib/shared/ai-client'
import type { ExtractedItem } from '@/lib/support/inbox-types'
import { amountsIn, guardReply, suggestReply } from '@/lib/support/wa-ai/reply'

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

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false }

describe('amountsIn outside India', () => {
  it('reads the store currency in both number styles, sign or code before or after', () => {
    expect(amountsIn('€1,299.00 or 1.299,00 € or EUR 1299 or 1 299,50 € or 50 euros or 12,50 €', 'EUR')).toEqual([1299, 1299, 1299, 1299.5, 50, 12.5])
  })

  it('reads yen without decimals and Swiss grouping', () => {
    expect(amountsIn('¥1,299 and 1.299 ¥', 'JPY')).toEqual([1299, 1299])
    expect(amountsIn("CHF 1’299.50 and 1'299 CHF", 'CHF')).toEqual([1299.5, 1299])
  })

  it('ignores quantities and sizes', () => {
    expect(amountsIn('2 kg, 110 g, 13 mm, order 1234', 'EUR')).toEqual([])
  })
})

describe('guardReply outside India', () => {
  it('keeps the catalog price in either number style', () => {
    expect(guardReply('Der Hammer kostet 12,50 €. Auf Lager.', [12.5], [], 'EUR')).toEqual({ text: 'Der Hammer kostet 12,50 €. Auf Lager.', dropped: 0 })
    expect(guardReply('Total €1,299.00', [1299], [], 'EUR').dropped).toBe(0)
  })

  it('drops an invented price', () => {
    const r = guardReply('Der Hammer kostet 12,50 €. Heute nur 10 €. Auf Lager.', [12.5], [], 'EUR')
    expect(r.text).toBe('Der Hammer kostet 12,50 €. Auf Lager.')
    expect(r.dropped).toBe(1)
  })

  it('drops a price in another currency, even with the right number', () => {
    expect(guardReply('It is ₹250.', [250], [], 'EUR').text).toBe('')
    expect(guardReply('It is $250.', [250], [], 'EUR').text).toBe('')
    expect(guardReply('It is Rs 250. It is 250/-.', [250], [], 'EUR').text).toBe('')
  })

  it('reads rupees as before in an Indian store', () => {
    expect(guardReply('It is ₹250.', [250], [], INDIA_REGION.currency).text).toBe('It is ₹250.')
    expect(guardReply('It is €250.', [250]).text).toBe('It is €250.')
  })
})

describe('suggestReply', () => {
  const items: ExtractedItem[] = [{
    text: 'hammer', name: 'Hammer', qty: null, unit: null, specs: {},
    matches: [{ productId: 'p1', variantId: null, name: 'Claw hammer', sku: null, price: 250, mrp: null, stockStatus: 'in_stock', stockQty: 3, unit: null, imageUrl: null, url: null, score: 1 }],
  }]
  const facts = { intent: 'product_enquiry' as const, brand: 'Shop', customerName: null, lang: null, items, orders: [], customerText: 'How much is the hammer?' }
  const sent = () => vi.mocked(aiChat).mock.calls.at(-1)![0].messages.map(m => m.content).join('\n')

  it('keeps the Indian prompt word for word', async () => {
    storeLocaleForPrompt.mockResolvedValue(promptLocale(INDIA_REGION))
    vi.mocked(aiChat).mockResolvedValueOnce({ content: 'The claw hammer is ₹250.' } as never)
    expect(await suggestReply(facts)).toBe('The claw hammer is ₹250.')
    expect(sent()).toContain('You write WhatsApp replies for Shop, a shop in India, as its staff.')
    expect(sent()).toContain('Quote a price only as written in the facts (₹ amount exactly as given).')
    expect(sent()).toContain('   - Claw hammer, ₹250, in stock')
  })

  it("says a pack's price with the pack, and lets a piece's price through no more", async () => {
    storeLocaleForPrompt.mockResolvedValue(promptLocale(INDIA_REGION))
    vi.mocked(aiChat).mockResolvedValueOnce({ content: 'The nails are ₹236 / box. One nail is ₹23.60.' } as never)
    const nails = [{ ...items[0], matches: [{ ...items[0].matches[0], name: 'Nails', price: 23.6, asked: { price: 236, pack: 'box', varies: false } }] }]
    expect(await suggestReply({ ...facts, items: nails })).toBe('The nails are ₹236 / box.')
    expect(sent()).toContain('   - Nails, ₹236 / box, in stock')
    expect(sent()).toContain('(₹ amount exactly as given, and for which pack)')
  })

  it("names Germany and euros in a German store's prompt and drops a rupee price", async () => {
    storeLocaleForPrompt.mockResolvedValue(promptLocale(GERMANY))
    vi.mocked(aiChat).mockResolvedValueOnce({ content: 'Der Hammer kostet €250. Heute nur ₹200.' } as never)
    expect(await suggestReply(facts)).toBe('Der Hammer kostet €250.')
    expect(sent()).toContain('a shop in Germany')
    expect(sent()).toContain('(€ amount exactly as given)')
    expect(sent()).toContain('   - Claw hammer, €250, in stock')
  })
})
