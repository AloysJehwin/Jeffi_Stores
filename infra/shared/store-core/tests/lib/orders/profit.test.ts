import { describe, it, expect } from 'vitest'
import { orderProfit, withoutSuppliers, type ProfitInput, type ProfitLineRow, type ProfitOrder, type SupplierRow, type TraceRow } from '@/lib/orders/profit'

const order = (o: Partial<ProfitOrder> = {}): ProfitOrder => ({
  status: 'delivered', payment_status: 'paid', currency: 'INR', store_currency: 'INR', total_amount: '1180', tax_amount: '180',
  discount_amount: '0', business_discount_amount: '0', shipping_amount: '0', cod_fee_amount: '0', prices_include_tax: null, tax_on_delivery: false,
  sold: true, replacement: false, costed: true, refunded: '0', ...o,
})
const line = (l: Partial<ProfitLineRow> = {}): ProfitLineRow => ({
  id: 'l1', product_id: 'p1', variant_id: null, sub_variant_id: null, product_name: 'Socket screw', quantity: '10', unit: 'pcs', pieces: '10',
  total_price: '1180', taxable_amount: '1000', tax_amount: '180', buying_price: '60', gst_percentage: '18', ...l,
})
const trace = (t: Partial<TraceRow> = {}): TraceRow => ({
  line_id: null, product_id: 'p1', variant_id: null, sub_variant_id: null, pieces: '10', serial_number: null, batch: 'LOT-A', expiry_date: null,
  grn_id: 'g1', grn_number: 'GRN-1', po_id: 'po1', po_number: 'PO-1', supplier_id: 's1', supplier_name: 'Bolt House', unit_cost: '50', currency: 'INR', ...t,
})
const supplier = (s: Partial<SupplierRow> = {}): SupplierRow => ({
  line_id: 'l1', supplier_id: 's1', supplier_name: 'Bolt House', unit_cost: '50', currency: 'INR', gst_inclusive: false, is_preferred: false, ...s,
})
const run = (i: Partial<ProfitInput>) => orderProfit({ order: order(), lines: [line()], traces: [], ledger: [], suppliers: [], ...i })

describe('orderProfit: where the cost comes from', () => {
  it('takes the buying price per piece where nothing tells the pieces apart', () => {
    const p = run({ lines: [line({ quantity: '4', unit: 'packet', pieces: '80', buying_price: '5' })] })
    expect(p.totals).toEqual({ sales: 1000, cost: 400, profit: 600, margin: 0.6 })
    expect(p).toMatchObject({ state: 'earned', basis: 'price', estimate: false, costedLines: 1, lineCount: 1 })
  })

  it('tells the way from the price on the order to what is left without tax', () => {
    const steps = (p: ReturnType<typeof run>) => p.lines.map(l => [l.charged, l.discount, l.tax, l.sales])
    expect(steps(run({}))).toEqual([[1180, 0, 180, 1000]])
    expect(steps(run({ order: order({ discount_amount: '118', total_amount: '1062', tax_amount: '162' }) }))).toEqual([[1180, 118, 162, 900]])
    // Tax on top of the price was never in it.
    expect(steps(run({ order: order({ prices_include_tax: false }), lines: [line({ total_price: '1000' })] }))).toEqual([[1000, 0, 0, 1000]])
  })

  it('a supplier priced from a catalogue says its list price and discount', () => {
    const p = run({ lines: [line({ buying_price: null })], suppliers: [supplier({ unit_cost: '60', list_price: '100', discount_pct: '40' }), supplier({ supplier_id: 's2', supplier_name: 'Nut Works' })] })
    expect(p.lines[0].suppliers.map(s => [s.name, s.listPrice, s.discountPct])).toEqual([['Nut Works', null, null], ['Bolt House', 100, 40]])
  })

  it("a supplier's price for the very sub-option sold comes before a buying price taken from the product above", () => {
    const suppliers = [supplier({ unit_cost: '40' }), supplier({ supplier_id: 's2', supplier_name: 'Nut Works', unit_cost: '54.5', own: true })]
    const own = run({ lines: [line({ own_price: false })], suppliers })
    expect(own.lines[0]).toMatchObject({ cost: 545 })
    expect(own.lines[0].parts[0]).toMatchObject({ from: 'supplier', supplier: { name: 'Nut Works' } })
    // Its own buying price wins, and one from above stays where no supplier names the sub-option.
    expect(run({ lines: [line({ own_price: true })], suppliers }).lines[0].cost).toBe(600)
    expect(run({ lines: [line({ own_price: false })], suppliers: [supplier({ unit_cost: '40', own: false })] }).lines[0].cost).toBe(600)
  })

  it('a batch costs what its own receipt says, whatever the buying price is now', () => {
    const p = run({ traces: [trace()] })
    expect(p.totals).toMatchObject({ cost: 500, profit: 500 })
    expect(p.basis).toBe('receipt')
    expect(p.lines[0].parts).toEqual([
      { pieces: 10, unitCost: 50, from: 'receipt', batch: 'LOT-A', serials: [], supplier: { id: 's1', name: 'Bolt House' }, receipt: { number: 'GRN-1', poId: 'po1', poNumber: 'PO-1' } },
    ])
  })

  it('a line out of two batches of two suppliers has a row for each', () => {
    const p = run({ traces: [trace({ pieces: '6' }), trace({ pieces: '4', batch: 'LOT-B', grn_id: 'g2', grn_number: 'GRN-2', supplier_id: 's2', supplier_name: 'Nut Works', unit_cost: '70' })] })
    expect(p.lines[0].cost).toBe(580)
    expect(p.lines[0].parts.map(x => [x.pieces, x.unitCost, x.supplier?.name])).toEqual([[6, 50, 'Bolt House'], [4, 70, 'Nut Works']])
  })

  it('serial numbers stay with their own line and join into one row per receipt', () => {
    const p = run({
      order: order({ total_amount: '2360' }),
      lines: [line({ quantity: '2', pieces: '2' }), line({ id: 'l2', quantity: '1', pieces: '1' })],
      traces: [
        trace({ line_id: 'l1', pieces: '1', serial_number: 'SN1' }), trace({ line_id: 'l2', pieces: '1', serial_number: 'SN3', unit_cost: '90', grn_number: 'GRN-9' }),
        trace({ line_id: 'l1', pieces: '1', serial_number: 'SN2' }),
      ],
    })
    expect(p.lines[0].parts).toHaveLength(1)
    expect(p.lines[0].parts[0]).toMatchObject({ pieces: 2, serials: ['SN1', 'SN2'] })
    expect(p.lines[1].cost).toBe(90)
  })

  it('an order from before the ledger shares its line between its serial numbers', () => {
    const p = run({ lines: [line({ quantity: '3', pieces: '3' })], traces: ['A', 'B', 'C'].map(s => trace({ line_id: 'l1', pieces: null, serial_number: s })) })
    expect(p.lines[0].parts[0].pieces).toBe(3)
  })

  it('pieces an order change put back are not counted, also when their batch was sold out by then', () => {
    const p = run({ lines: [line({ pieces: '6' })], traces: [trace({ pieces: '10' }), trace({ pieces: '-4', grn_id: null, grn_number: null, unit_cost: null })] })
    expect(p.lines[0].parts.map(x => x.pieces)).toEqual([6])
  })

  it('pieces without a receipt take the buying price, and the line is mixed', () => {
    const p = run({ traces: [trace({ pieces: '4' })], suppliers: [supplier()] })
    expect(p.lines[0].cost).toBe(4 * 50 + 6 * 60)
    expect(p.basis).toBe('mixed')
    expect(p.lines[0].suppliers[0]).toMatchObject({ profit: 500, margin: 0.5 })
  })

  it('a receipt with no price typed keeps its supplier and takes the buying price', () => {
    const [part] = run({ traces: [trace({ unit_cost: '0' })] }).lines[0].parts
    expect(part).toMatchObject({ from: 'price', unitCost: 60, supplier: { id: 's1' }, receipt: { number: 'GRN-1' } })
  })
})

describe('orderProfit: possible suppliers', () => {
  const suppliers = [
    supplier({ is_preferred: true, unit_cost: '82.60', gst_inclusive: true }), supplier({ supplier_id: 's2', supplier_name: 'Nut Works', unit_cost: '40' }),
    supplier({ supplier_id: 's3', supplier_name: 'Far East', unit_cost: '1', currency: 'USD' }), supplier({ supplier_id: 's4', supplier_name: 'New One', unit_cost: '0' }),
  ]

  it('lists everyone with what the order would earn: tax out of the price, other money not compared, no price said', () => {
    const list = run({ suppliers }).lines[0].suppliers
    expect(list.map(s => [s.id, s.unitCost, s.profit, s.margin, s.best, s.preferred])).toEqual([
      ['s2', 40, 600, 0.6, true, false],
      ['s1', 70, 300, 0.3, false, true],
      ['s4', null, null, null, false, false],
      ['s3', 1, null, null, false, false],
    ])
    expect(list[3]).toMatchObject({ otherCurrency: true, currency: 'USD' })
  })

  it('without a buying price the preferred supplier stands in, else the cheapest, as an estimate', () => {
    const lines = [line({ buying_price: '0' })]
    expect(run({ lines, suppliers })).toMatchObject({ basis: 'supplier', estimate: true, totals: { cost: 700, profit: 300 } })
    expect(run({ lines, suppliers: suppliers.slice(1) }).totals).toMatchObject({ cost: 400 })
  })

  it('a line whose pieces are all known by receipt lists nobody', () => {
    expect(run({ traces: [trace()], suppliers }).lines[0].suppliers).toEqual([])
  })

  it('who may not see suppliers gets the figures only', () => {
    const p = withoutSuppliers(run({ traces: [trace({ pieces: '4' })], suppliers }))
    expect(JSON.stringify(p)).not.toMatch(/Bolt House|GRN-1|PO-1|Nut Works/)
    expect(p.totals?.cost).toBe(560)
  })
})

describe('orderProfit: nothing typed', () => {
  it('0 is no cost: the line is left out and never earns 100 %', () => {
    const p = run({ order: order({ total_amount: '2360' }), lines: [line(), line({ id: 'l2', product_id: 'p2', buying_price: '0' })] })
    expect(p).toMatchObject({ costedLines: 1, lineCount: 2, totals: { sales: 1000, cost: 600, profit: 400, margin: 0.4 } })
    expect(p.lines[1]).toMatchObject({ cost: null, profit: null, margin: null })
  })

  it('no line with a cost: no figures; a line without a product does no harm', () => {
    const p = run({ lines: [line({ product_id: null, buying_price: null, gst_percentage: null })] })
    expect(p.totals).toBeNull()
    expect(p.basis).toBeNull()
  })

  it('a cost next to nothing does not read as 100 %', () => {
    expect(run({ lines: [line({ pieces: '1', buying_price: '0.01' })] }).totals?.margin).toBe(0.999)
  })
})

describe('orderProfit: sales as Finance counts them', () => {
  it('takes the coupon and the business discount off once, spread over the lines, and their tax with them', () => {
    const p = run({
      order: order({ total_amount: '2124', discount_amount: '118', business_discount_amount: '118' }),
      lines: [line(), line({ id: 'l2', product_id: 'p2' })],
    })
    expect(p.lines.map(l => l.sales)).toEqual([900, 900])
    expect(p.totals?.sales).toBe(1800)
  })

  it('the delivery charge counts as sales', () => {
    const p = run({ order: order({ total_amount: '1260', shipping_amount: '50', cod_fee_amount: '30' }) })
    expect(p).toMatchObject({ delivery: 80, totals: { sales: 1080, cost: 600, profit: 480 } })
  })

  it('a tax of the store’s own: the amounts are saved less the discount, the delivery charge with its tax', () => {
    const p = run({
      order: order({ currency: 'EUR', store_currency: 'EUR', total_amount: '119', tax_amount: '19', discount_amount: '11.90', shipping_amount: '11.90', prices_include_tax: true, tax_on_delivery: true }),
      lines: [line({ total_price: '119', taxable_amount: '90', tax_amount: '17.10', buying_price: '5' })],
    })
    expect(p.lines[0].sales).toBe(90)
    expect(p.delivery).toBe(10)
  })

  it('tax on top of the price is no sales', () => {
    const p = run({
      order: order({ currency: 'USD', store_currency: 'USD', total_amount: '115', tax_amount: '10', shipping_amount: '5', prices_include_tax: false, tax_on_delivery: true }),
      lines: [line({ total_price: '100', taxable_amount: '100', tax_amount: '10', buying_price: '5' })],
    })
    expect(p.totals).toMatchObject({ sales: 105, cost: 50 })
  })

  it('no tax in the store: what was paid is the sales', () => {
    expect(run({ lines: [line({ taxable_amount: '0', tax_amount: '0' })], order: order({ tax_amount: '0' }) }).totals?.sales).toBe(1180)
  })

  it('services bought with a line belong to it', () => {
    const p = run({ order: order({ total_amount: '1298' }), lines: [line({ addons_total: '118', addons_taxable: '100', addons_tax: '18' })] })
    expect(p.lines[0].sales).toBe(1100)
  })

  it('part of the money and of the goods went back: both come off by their share', () => {
    const p = run({ order: order({ payment_status: 'refunded', refunded: '236' }), ledger: [{ product_id: 'p1', variant_id: null, sub_variant_id: null, sold: '10', back: '2' }] })
    expect(p).toMatchObject({ state: 'earned', refunded: 200, costBack: 120, totals: { sales: 800, cost: 480, profit: 320, margin: 0.4 } })
  })

  it('all the money went back: what is left is the cost of goods that did not come back', () => {
    const back = (n: string) => run({ order: order({ payment_status: 'refunded', refunded: '1180' }), ledger: [{ product_id: 'p1', variant_id: null, sub_variant_id: null, sold: '10', back: n }] })
    expect(back('10')).toMatchObject({ state: 'refunded', totals: { sales: 0, cost: 0, profit: 0, margin: null } })
    expect(back('4').totals).toMatchObject({ sales: 0, cost: 360, profit: -360 })
  })

  it('cancelled or returned earns nothing, unpaid is expected, a free replacement costs its goods', () => {
    expect(run({ order: order({ status: 'cancelled', sold: false }) })).toMatchObject({ state: 'cancelled', totals: null })
    expect(run({ order: order({ status: 'returned', sold: false }) })).toMatchObject({ state: 'returned', totals: null })
    expect(run({ order: order({ payment_status: 'unpaid', status: 'confirmed', sold: false }) })).toMatchObject({ state: 'expected', totals: { profit: 400 } })
    expect(run({ order: order({ total_amount: '0', replacement: true }), lines: [line({ taxable_amount: '0', tax_amount: '0' })] })).toMatchObject({ state: 'replacement', totals: { sales: 0, cost: 600, profit: -600, margin: null } })
  })

  it('money of another currency is never compared: no buying price, no receipt', () => {
    expect(run({ order: order({ store_currency: 'EUR' }) }).totals).toBeNull()
    expect(run({ traces: [trace({ currency: 'USD' })] }).lines[0].parts[0]).toMatchObject({ from: 'price', unitCost: 60 })
  })
})
