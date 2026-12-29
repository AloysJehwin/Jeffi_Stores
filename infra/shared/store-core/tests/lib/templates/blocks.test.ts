import { describe, it, expect } from 'vitest'
import { renderBlocks, type EmailProduct } from '@/lib/templates/blocks'

const pick = (over: Partial<EmailProduct> = {}): EmailProduct => ({ name: 'Shirt', url: 'https://shop.example/products/shirt', price: '1,299.5', mrp: '1,500', ...over })
const draw = (p: EmailProduct) => renderBlocks([{ type: 'products', items: [p] }])

describe("a mail's picked products", () => {
  it('print ₹ when the pick carries no currency, as before', () => {
    const html = draw(pick())
    expect(html).toContain('>₹1,500</span>')
    expect(html).toContain('>₹1,299.5</strong>')
  })

  it("print a store abroad's sign, spaced after a letter", () => {
    expect(draw(pick({ currency: 'EUR', price: '1,299.50', mrp: null }))).toContain('>€1,299.50</strong>')
    expect(draw(pick({ currency: 'CHF', price: '10.00', mrp: null }))).toContain('>CHF 10.00</strong>')
  })

  it("say From before the lowest of its options' prices", () => {
    expect(draw(pick({ from: true }))).toContain('>From ₹1,299.5</strong>')
  })

  it('name the pack a price is for', () => {
    expect(draw(pick({ price: '236', mrp: '300', pack: 'box' }))).toContain('>₹300</span>&nbsp;<strong style="color:#1a3a4a;font-size:16px;">₹236 / box</strong>')
    expect(draw(pick({ from: true, price: '999', mrp: null, pack: 'm2' }))).toContain('>From ₹999 / m²</strong>')
  })
})
