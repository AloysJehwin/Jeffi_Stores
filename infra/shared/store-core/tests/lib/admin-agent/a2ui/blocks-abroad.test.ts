// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { describeResult } from '@/lib/admin-agent/a2ui/confirmation'
import { isA2uiBlock, type A2uiComponent } from '@/lib/admin-agent/a2ui/protocol'
import { RENDER_UI_MORE_TOOL, RENDER_UI_TOOL, renderUiTools } from '@/lib/admin-agent/a2ui/render-ui'
import { checkedBlocks, previewBlocks } from '@/lib/admin-agent/a2ui/server'
import { drawnAbroad, drawnIn, fmtMoney } from '@/lib/admin-agent/format'
import { countryLocale } from '@/lib/ai/prompt-locale'
import { INDIA_REGION } from '@jeffi/i18n'

const GERMANY = { isIndia: false, currency: 'EUR', timeZone: 'Europe/Berlin' }
type Region = typeof GERMANY | typeof INDIA_REGION

const drawn = (block: unknown, region?: Region) => checkedBlocks([block], 'server', undefined, region).blocks
const text = (block: unknown, region?: Region) => JSON.stringify(drawn(block, region))
const components = (block: unknown, region?: Region): A2uiComponent[] =>
  drawn(block, region).filter(isA2uiBlock).flatMap(b => b.messages).flatMap(m => m.updateComponents?.components ?? [])

const orders = { type: 'order_list', orders: [{ id: 'o1', order_number: 'ORD-1', status: 'paid', total: 1234.5, created_at: '2026-01-02' }] }

describe('blocks drawn for a store abroad', () => {
  it('show amounts in the store currency, and in rupees for India or no region', () => {
    expect(text(orders, GERMANY)).toContain('€1,234.50')
    expect(text(orders, GERMANY)).not.toContain('₹')
    expect(text(orders)).toContain('₹1,234.50')
    expect(components(orders, INDIA_REGION)).toEqual(components(orders))
  })

  it("read a card's money stat in the store currency under either format name", () => {
    const card = (format: string) => ({ type: 'card', title: 'INV-1', stats: [{ label: 'Total', value: 24975, format }] })
    expect(text(card('money'), GERMANY)).toContain('€24,975.00')
    expect(text(card('inr'), GERMANY)).toContain('€24,975.00')
    expect(text(card('money'))).toContain('₹24,975.00')
  })

  it("put a timeline event on the store's clock", () => {
    const timeline = { type: 'timeline', events: [{ at: '2026-11-02T10:30:00Z', title: 'Shipped' }, { at: '2026-07-02T10:30:00Z', title: 'Paid' }] }
    const times = (region?: Region) =>
      components(timeline, region)
        .filter(c => c.component === 'Text' && typeof c.text === 'object')
        .map(c => (c.text as any).args.value)
    expect(times(GERMANY)).toEqual(['2026-11-02T11:30:00+01:00', '2026-07-02T12:30:00+02:00'])
    expect(times()).toEqual(['2026-11-02T16:00:00+05:30', '2026-07-02T16:00:00+05:30'])
  })

  it('check a phone field for + and a country code instead of an Indian mobile', () => {
    const form = { type: 'form', title: 'F', intent: 'F', fields: [{ label: 'Phone', input: 'phone' }] }
    const checks = (region?: Region) => JSON.stringify(components(form, region).filter(c => c.component === 'TextField').map(c => c['@checks']))
    expect(checks(GERMANY)).toContain('must be a phone number with + and its country code')
    expect(checks(GERMANY)).not.toContain('10-digit')
    expect(checks()).toContain('must be a 10-digit mobile number')
  })

  it("call a quotation line's tax GST in India only", () => {
    const quote = { type: 'document', kind: 'quotation', title: 'QT-1', lines: [{ name: 'Lamp', qty: 1, rate: 100, amount: 119, taxPct: 19 }] }
    expect(text(quote, GERMANY)).toContain('· tax 19%')
    expect(text(quote, GERMANY)).not.toContain('GST')
    expect(text(quote)).toContain('· GST 19%')
  })

  it('draw a proposal preview in the store currency', () => {
    expect(JSON.stringify(previewBlocks({ ui_blocks: [orders] }, GERMANY))).toContain('€1,234.50')
  })
})

describe('the drawing scope', () => {
  it('ends with the draw, also when it throws', () => {
    expect(drawnIn(GERMANY, () => [drawnAbroad(), fmtMoney(5)])).toEqual([true, '€5.00'])
    expect(() => drawnIn(GERMANY, () => { throw new Error('x') })).toThrow('x')
    expect(drawnAbroad()).toBe(false)
    expect(fmtMoney(5)).toBe('₹5.00')
  })

  it('treats India and no region alike', () => {
    expect(drawnIn(INDIA_REGION, () => drawnAbroad())).toBe(false)
    expect(drawnIn(null, () => fmtMoney('12'))).toBe('₹12.00')
  })
})

describe('outcomes and the render_ui tool abroad', () => {
  it('name the currency an outcome reports, and rupees otherwise', () => {
    expect(describeResult('x', { invoiceId: 'i1', invoiceNumber: 'INV-1', total: 100, currency: 'EUR' })?.text).toBe('Invoice INV-1 · €100.00')
    expect(describeResult('x', { invoiceId: 'i1', invoiceNumber: 'INV-1', total: 100, currency: 'INR' })?.text).toBe('Invoice INV-1 · ₹100.00')
    expect(describeResult('x', { invoiceId: 'i1', invoiceNumber: 'INV-1', total: 100, currency: 'euro' })?.text).toBe('Invoice INV-1 · ₹100.00')
  })

  it("keeps India's tool and words, and tells a German store its sign and Tax ID", () => {
    expect(renderUiTools(countryLocale('IN'))).toEqual([RENDER_UI_TOOL, RENDER_UI_MORE_TOOL])
    const abroad = renderUiTools(countryLocale('DE')).map(t => t.function.description).join('\n')
    expect(abroad).toContain('€')
    expect(abroad).toContain('Tax ID')
    expect(abroad).not.toMatch(/₹|GSTIN|Indian mobile/)
    expect(abroad).not.toContain('Delhivery')
    expect(RENDER_UI_MORE_TOOL.function.description).toContain('"detail":"Via Delhivery"')
  })
})
