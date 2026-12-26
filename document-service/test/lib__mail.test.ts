import { describe, it, expect, vi, beforeEach } from 'vitest'

// mail.ts POSTs to the messaging service via fetch; every dep is mocked.
vi.mock('@jeffi/service-auth', () => ({ signServiceToken: vi.fn(() => 'signed-token') }))
vi.mock('@jeffi/tenancy', () => ({ currentTenant: vi.fn(), queryOne: vi.fn(async () => null), PLATFORM_TENANT_ID: 'platform' }))
vi.mock('../src/lib/mail-template', () => ({
  applyMailTheme: vi.fn((html: string) => `themed:${html}`),
  mailShell: vi.fn(() => '<shell/>'),
}))
vi.mock('../src/lib/reply-context', () => ({ recordEmailSend: vi.fn(), dropUnasked: vi.fn() }))
vi.mock('../src/lib/brand', () => ({
  currentBrandNameAsync: vi.fn(async () => 'Acme'),
  customerMailFromAsync: vi.fn(async () => '"Acme" <noreply@acme.test>'),
  storeAddressLine: vi.fn(async () => '1 Main St'),
  storeContactLine: vi.fn(async () => '99999 | a@b.test'),
  storeMailTheme: vi.fn(async () => ({ accent: '#111' })),
}))
vi.mock('../src/lib/store-region', async importOriginal => {
  const { INDIA_REGION } = await import('@jeffi/i18n')
  return { ...(await importOriginal<any>()), getStoreRegion: vi.fn(async () => INDIA_REGION) }
})

import {
  sendInvoiceFinalizedEmail,
  sendQuotationFinalizedEmail,
  sendPurchaseOrderEmail,
  sendBusinessInvoiceGeneratedEmail,
  sendPOReceiveNotificationEmail,
} from '../src/lib/mail.js'
import { currentTenant, queryOne } from '@jeffi/tenancy'
import { dropUnasked, recordEmailSend } from '../src/lib/reply-context'
import { INDIA_REGION, defaultsForCountry } from '@jeffi/i18n'
import { mailShell } from '../src/lib/mail-template'
import { currentBrandNameAsync, storeContactLine } from '../src/lib/brand'
import { getStoreRegion } from '../src/lib/store-region'

const okFetch = (body: object = { id: 'msg-1', status: 'sent', provider_ref: '<ref@ses>' }) =>
  vi.fn(async () => ({ ok: true, json: async () => body, statusText: 'OK' }) as any)

function lastFetchBody() {
  const call = vi.mocked(globalThis.fetch as any).mock.calls.at(-1)!
  return { url: call[0], init: call[1], body: JSON.parse(call[1].body) }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(currentTenant).mockReturnValue({ tenantId: 't1', slug: 'acme' } as any)
})

describe('mail send() plumbing', () => {
  it('posts to the messaging service with a signed bearer token and theming', async () => {
    globalThis.fetch = okFetch()
    const r = await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/1', 1234.5)
    expect(r).toEqual({ success: true, messageId: 'msg-1', error: undefined })
    const { url, init, body } = lastFetchBody()
    expect(url).toContain('/messages')
    expect(init.headers.authorization).toBe('Bearer signed-token')
    expect(body.channel).toBe('email')
    expect(body.to).toBe('c@x.test')
    expect(body.from).toBe('"Acme" <noreply@acme.test>')
    expect(body.reference).toBe('invoice_finalized')
    expect(body.metadata).toMatchObject({ invoiceNumber: 'INV/1', totalAmount: 1234.5, orderNumber: null })
    expect(String(body.body)).toContain('themed:')
  })

  it('falls back to the platform tenant when none in scope', async () => {
    vi.mocked(currentTenant).mockReturnValue(null as any)
    globalThis.fetch = okFetch()
    await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/9', 10)
    // signServiceToken still called; no throw is the contract
    expect(lastFetchBody().body.to).toBe('c@x.test')
  })

  it('returns an error Result when the service responds !ok', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, statusText: 'Bad', json: async () => ({ message: 'nope' }) }) as any)
    const r = await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/2', 10)
    expect(r.success).toBe(false)
    expect(r.error).toBe('nope')
  })

  it('returns success:false when the provider reports status failed', async () => {
    globalThis.fetch = okFetch({ id: 'm', status: 'failed', error: 'bounce' })
    const r = await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/3', 10)
    expect(r.success).toBe(false)
    expect(r.error).toBe('bounce')
  })

  it('records the email send against a reply context (non-failed)', async () => {
    globalThis.fetch = okFetch({ id: 'm', status: 'sent', provider_ref: '<r@ses>' })
    await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/4', 10, 'ORD/1', 'https://v', {
      contextId: 'ctx1',
      replyTo: 'reply+tok@reply.test',
    })
    expect(recordEmailSend).toHaveBeenCalledWith('ctx1', '<r@ses>')
    expect(lastFetchBody().body.reply_to).toBe('reply+tok@reply.test')
  })

  it('does NOT record when the send failed even with a reply target', async () => {
    globalThis.fetch = okFetch({ id: 'm', status: 'failed' })
    await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/5', 10, undefined, undefined, {
      contextId: 'ctx2',
      replyTo: 'reply+t@reply.test',
    })
    expect(recordEmailSend).not.toHaveBeenCalled()
    expect(dropUnasked).toHaveBeenCalledWith({ contextId: 'ctx2', replyTo: 'reply+t@reply.test' })
  })

  it('returns an error Result when fetch throws', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error('network down')
    }) as any
    const r = await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/6', 10)
    expect(r.success).toBe(false)
    expect((r.error as Error).message).toBe('network down')
  })
})

describe('mail templates — per-function references & reply copy branches', () => {
  beforeEach(() => {
    globalThis.fetch = okFetch()
  })

  it('invoice: orderNumber present vs absent in metadata', async () => {
    await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/7', 100, 'ORD/7', 'https://v')
    expect(lastFetchBody().body.metadata.orderNumber).toBe('ORD/7')
  })

  it('quotation_finalized reference + subject', async () => {
    const r = await sendQuotationFinalizedEmail('c@x.test', 'Jo', 'Q/1', 500, 'https://v')
    expect(r.success).toBe(true)
    const b = lastFetchBody().body
    expect(b.reference).toBe('quotation_finalized')
    expect(b.subject).toContain('Q/1')
    expect(b.metadata).toMatchObject({ quoteNumber: 'Q/1', totalAmount: 500 })
  })

  it('quotation with a reply target sets reply_to', async () => {
    await sendQuotationFinalizedEmail('c@x.test', 'Jo', 'Q/2', 1, 'https://v', { contextId: 'cx', replyTo: 'r@r.test' })
    expect(lastFetchBody().body.reply_to).toBe('r@r.test')
  })

  it('purchase_order builds item rows and uses contactName||supplierName', async () => {
    const r = await sendPurchaseOrderEmail('s@x.test', '', 'Supplier Co', 'PO/1', 900, [
      { product_name: 'Wire', variant_name: 'Red', quantity: 2, unit_cost: 50 },
      { product_name: 'Nut', variant_name: null, quantity: 4, unit_cost: 10 },
    ], 'https://v')
    expect(r.success).toBe(true)
    expect(lastFetchBody().body.reference).toBe('purchase_order')
    expect(lastFetchBody().body.metadata).toMatchObject({ poNumber: 'PO/1', supplierName: 'Supplier Co', totalAmount: 900 })
  })

  it('business invoice reference + metadata', async () => {
    const r = await sendBusinessInvoiceGeneratedEmail('c@x.test', 'Jo', 'INV/B', 'ORD/B', 777, 'https://v')
    expect(r.success).toBe(true)
    expect(lastFetchBody().body.reference).toBe('business_invoice_generated')
    expect(lastFetchBody().body.metadata).toMatchObject({ invoiceNumber: 'INV/B', orderNumber: 'ORD/B', totalAmount: 777 })
  })

  it('PO receive: fully-received vs partially-received status label', async () => {
    await sendPOReceiveNotificationEmail('s@x.test', 'Sam', 'Supplier', 'PO/2', 'GRN/1', 'received', [
      { product_name: 'Bolt', variant_name: null, quantity_received: 3, unit_cost: 5 },
    ])
    expect(lastFetchBody().body.subject).toContain('Fully Received')
    await sendPOReceiveNotificationEmail('s@x.test', '', 'Supplier', 'PO/3', 'GRN/2', 'partial', [
      { product_name: 'Bolt', variant_name: 'M6', quantity_received: 1, unit_cost: 5 },
    ])
    expect(lastFetchBody().body.subject).toContain('Partially Received')
    expect(lastFetchBody().body.reference).toBe('po_receive')
  })
})

describe("mails in the store's currency, with the phone for suppliers only", () => {
  const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') } as any
  const JP = { country: 'JP', isIndia: false, ...defaultsForCountry('JP') } as any
  const shellArgs = () => vi.mocked(mailShell).mock.calls.at(-1)![0]

  beforeEach(() => {
    globalThis.fetch = okFetch()
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    vi.mocked(queryOne).mockResolvedValue(null)
    vi.mocked(storeContactLine).mockImplementation(async (o?: { phone?: boolean }) => (o?.phone ? '99999 | a@b.test' : 'a@b.test'))
  })

  it("tells a paid invoice's buyer the amount paid and asks for no payment; an unpaid one is asked to pay by replying", async () => {
    const reply = { contextId: 'cx', replyTo: 'r@r.test' }
    await sendBusinessInvoiceGeneratedEmail('c@x.test', 'Jo', 'INV/B', 'ORD/B', 1234.5, 'https://v', null, { paid: true })
    expect(shellArgs().content).toContain('Amount paid:</strong>')
    await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/1', 1234.5, 'ORD/1', 'https://v', reply, { paid: true })
    expect(shellArgs().content).toContain('Amount paid:</strong>')
    expect(shellArgs().content).not.toContain('To pay')
    await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/1', 1234.5, 'ORD/1', 'https://v', reply)
    expect(shellArgs().content).toContain('Total Amount:</strong>')
    expect(shellArgs().content).toContain('To pay')
  })

  it("prints a German store's amounts in euros in every mail", async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(DE)
    const mails: Array<[() => Promise<unknown>, string[]]> = [
      [() => sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/1', 1234.5, 'ORD/1', 'https://v'), ['Total Amount:</strong> €1,234.50</p>']],
      [() => sendQuotationFinalizedEmail('c@x.test', 'Jo', 'Q/1', 1234.5, 'https://v'), ['Total Amount:</strong> €1,234.50</p>']],
      [() => sendBusinessInvoiceGeneratedEmail('c@x.test', 'Jo', 'INV/B', 'ORD/B', 1234.5, 'https://v'), ['Amount Due:</strong> €1,234.50</p>']],
      [
        () => sendPurchaseOrderEmail('s@x.test', 'Sam', 'Supplier Co', 'PO/1', 1234.5, [{ product_name: 'Wire', quantity: 2, unit_cost: 50 }]),
        ['Total Amount:</strong> €1,234.50</p>', '>€50.00</td>'],
      ],
      [
        () => sendPOReceiveNotificationEmail('s@x.test', 'Sam', 'Supplier Co', 'PO/1', 'GRN/1', 'received', [{ product_name: 'Wire', variant_name: null, quantity_received: 2, unit_cost: 50 }]),
        ['>€50.00</td>'],
      ],
    ]
    for (const [send, amounts] of mails) {
      await send()
      const { content } = shellArgs()
      for (const amount of amounts) expect(content).toContain(amount)
      expect(content).not.toContain('₹')
    }
    expect(getStoreRegion).toHaveBeenCalledTimes(mails.length)
  })

  it("writes amounts, quantities, units and the store's country as the paper itself does for a German reader; an Indian store's mail keeps its own", async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(DE)
    vi.mocked(queryOne).mockResolvedValue({ recipient_locale: 'de' })
    const lines = [
      { product_name: 'Stift', quantity: 1200, unit_cost: 10.5, base_unit: 'pcs', purchase_unit: 'box', purchase_unit_factor: '50' },
      { product_name: 'Draht', quantity: 2.5, unit_cost: 80, base_unit: 'm', base_unit_factor: '1', base_unit_dimension: 'length' },
    ]
    for (const send of [
      () => sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/1', 1234.5, 'ORD/1', 'https://v'),
      () => sendQuotationFinalizedEmail('c@x.test', 'Jo', 'Q/1', 1234.5, 'https://v'),
      () => sendBusinessInvoiceGeneratedEmail('c@x.test', 'Jo', 'INV/B', 'ORD/B', 1234.5, 'https://v'),
      () => sendPurchaseOrderEmail('s@x.test', 'Sam', 'Supplier Co', 'PO/1', 1234.5, lines),
    ]) {
      await send()
      expect(shellArgs().content).toContain('</strong> 1.234,50\u00a0€</p>')
      expect(shellArgs().content).not.toMatch(/€\d|1,234\.50/)
      expect(shellArgs().footerLines).toEqual(['1 Main St, Deutschland'])
    }
    for (const word of ['24 Karton (1 Karton = 50 Stück)', '>1.200 Stück</td>', '>10,50\u00a0€</td>', '>2,5 m</td>']) expect(shellArgs().content).toContain(word)

    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
    await sendPurchaseOrderEmail('s@x.test', 'Sam', 'Supplier Co', 'PO/1', 1234.5, lines)
    for (const word of ['</strong> ₹1,234.50</p>', '>1,200 pcs</td>', '>2.5 m</td>']) expect(shellArgs().content).toContain(word)
    expect(shellArgs().footerLines).toEqual(['1 Main St'])
  })

  it('prints whole yen, without decimals', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(JP)
    await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/1', 1200)
    expect(shellArgs().content).toContain('Total Amount:</strong> ¥1,200</p>')
    await sendPurchaseOrderEmail('s@x.test', 'Sam', 'Supplier Co', 'PO/1', 1200, [{ product_name: 'Wire', quantity: 24, unit_cost: 50 }])
    expect(shellArgs().content).toContain('Total Amount:</strong> ¥1,200</p>')
    expect(shellArgs().content).toContain('>¥50</td>')
    expect(shellArgs().content).not.toMatch(/¥[\d,]+\.\d/)
  })

  it("shows a shopper the store's email only, and a supplier its phone too", async () => {
    await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/1', 10)
    expect(shellArgs().content.endsWith('<p>a@b.test</p>')).toBe(true)
    await sendQuotationFinalizedEmail('c@x.test', 'Jo', 'Q/1', 10, 'https://v')
    expect(shellArgs().content.endsWith('<p>a@b.test</p>')).toBe(true)
    await sendBusinessInvoiceGeneratedEmail('c@x.test', 'Jo', 'INV/B', 'ORD/B', 10, 'https://v')
    expect(shellArgs().content.endsWith('<p>a@b.test</p>')).toBe(true)
    for (const call of vi.mocked(mailShell).mock.calls) expect(JSON.stringify(call[0])).not.toContain('99999')

    await sendPurchaseOrderEmail('s@x.test', 'Sam', 'Supplier Co', 'PO/1', 10, [{ product_name: 'Wire', quantity: 1, unit_cost: 10 }])
    expect(shellArgs().content.endsWith('<p>99999 | a@b.test</p>')).toBe(true)
    await sendPOReceiveNotificationEmail('s@x.test', 'Sam', 'Supplier Co', 'PO/1', 'GRN/1', 'received', [{ product_name: 'Wire', quantity_received: 1, unit_cost: 10 }])
    expect(shellArgs().content.endsWith('<p>99999 | a@b.test</p>')).toBe(true)
  })

  it('keeps an Indian mail as it was, but for the contact line', async () => {
    await sendInvoiceFinalizedEmail('c@x.test', 'Jo', 'INV/1', 123456.5, 'ORD/1', 'https://v')
    expect(shellArgs().content).toContain('Total Amount:</strong> ₹1,23,456.50</p>')
    expect(shellArgs().content.endsWith('<p>a@b.test</p>')).toBe(true)
    await sendPurchaseOrderEmail('s@x.test', 'Sam', 'Supplier Co', 'PO/1', 3000, [{ product_name: 'Wire', variant_name: 'Red', quantity: 2, unit_cost: 1500 }])
    expect(shellArgs().content).toContain('Total Amount:</strong> ₹3,000.00</p>')
    expect(shellArgs().content).toContain('>Wire / Red</td>')
    expect(shellArgs().content).toContain('>₹1,500.00</td>')
  })
})

describe('the lines of a supplier mail', () => {
  const cells = () => [...vi.mocked(mailShell).mock.calls.at(-1)![0].content.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(m => m[1]!.replace(/<br><span[^>]*>/g, ' | ').replace(/<\/span>/g, ''))

  beforeEach(() => {
    globalThis.fetch = okFetch()
  })

  it('count in pieces, name the packs, the supplier code and the variant once', async () => {
    const box = { base_unit: 'box', base_unit_factor: '10.000000', base_unit_dimension: 'count' }
    await sendPurchaseOrderEmail('s@x.test', 'Sam', 'Supplier Co', 'PO/1', 10, [
      { product_name: 'Pencil', quantity: 1200, unit_cost: 10, supplier_sku: 'P-1', ...box, purchase_unit: 'carton', purchase_unit_factor: '50' },
      { product_name: 'Mug — Blue', variant_name: 'Blue', quantity: 10, unit_cost: 100, ...box },
      { product_name: 'Wire', quantity: 12.5, unit_cost: 80, base_unit: 'kg', base_unit_factor: '1', base_unit_dimension: 'weight' },
    ])
    expect(cells()).toEqual([
      'Pencil | 24 carton (1 carton = 50 pcs) | Supplier code: P-1', '1,200 pcs', '₹10.00',
      'Mug — Blue', '10 pcs', '₹100.00',
      'Wire', '12.5 kg', '₹80.00',
    ])
    await sendPOReceiveNotificationEmail('s@x.test', 'Sam', 'Supplier Co', 'PO/1', 'GRN/1', 'partial', [{ product_name: 'Mug — Blue', variant_name: 'Blue', quantity_received: 5, unit_cost: 100, ...box }])
    expect(cells()).toEqual(['Mug — Blue', '5 pcs', '₹100.00'])
  })
})

describe('names in the mail HTML', () => {
  const shellArgs = () => vi.mocked(mailShell).mock.calls.at(-1)![0]

  beforeEach(() => {
    globalThis.fetch = okFetch()
  })

  it('escapes the names a visitor or the store typed, and leaves the subject as typed', async () => {
    await sendBusinessInvoiceGeneratedEmail('c@x.test', 'Smith & Sons <b>', 'INV/B', 'ORD/B', 10, 'https://v')
    expect(shellArgs().content).toContain('<p>Dear Smith &amp; Sons &lt;b&gt;,</p>')

    await sendPurchaseOrderEmail('s@x.test', '', 'A & B', 'PO/1', 10, [{ product_name: 'Nut <M6>', variant_name: 'Zinc & Steel', quantity: 1, unit_cost: 10 }])
    expect(shellArgs().content).toContain('<p>Dear A &amp; B,</p>')
    expect(shellArgs().content).toContain('>Nut &lt;M6&gt; / Zinc &amp; Steel</td>')
    expect(shellArgs().content).not.toContain('<M6>')

    vi.mocked(currentBrandNameAsync).mockResolvedValueOnce('Smith & Co').mockResolvedValueOnce('Smith & Co')
    await sendQuotationFinalizedEmail('c@x.test', 'Jo', 'Q/1', 10, 'https://v')
    expect(shellArgs().content).toContain('Please find your quotation from Smith &amp; Co.')
    expect(lastFetchBody().body.subject).toBe('Quotation Q/1 from Smith & Co')
  })
})
