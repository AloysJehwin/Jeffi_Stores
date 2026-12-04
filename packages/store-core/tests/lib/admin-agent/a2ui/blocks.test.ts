// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { confirmationSurface, describeResult, splitProposalBlocks } from '@/lib/admin-agent/a2ui/confirmation'
import { toDisplayBlocks } from '@/lib/admin-agent/a2ui/from-blocks'
import { isA2uiBlock, originOf, type A2uiMessage } from '@/lib/admin-agent/a2ui/protocol'
import { renderContext, renderUi } from '@/lib/admin-agent/a2ui/render-ui'
import { checkedBlocks, previewBlocks } from '@/lib/admin-agent/a2ui/server'
import { validateSurface } from '@/lib/admin-agent/a2ui/validate'

const componentsOf = (messages: A2uiMessage[]) => messages.flatMap(m => m.updateComponents?.components ?? [])
const kinds = (messages: A2uiMessage[]) => new Set(componentsOf(messages).map(c => c.component))
const eventsOf = (messages: A2uiMessage[]) => componentsOf(messages).map(c => (c.action as any)?.event?.name).filter(Boolean)
const messagesOf = (blocks: unknown[]) => blocks.filter(isA2uiBlock).flatMap(b => b.messages)

const line = (i: number) => ({ name: `Item ${i}`, qty: 2, unit: 'pcs', rate: 100, amount: 200, sku: `SKU${i}`, taxPct: 18 })

const EVERY_BLOCK: Record<string, unknown>[] = [
  { type: 'heading', value: 'Title', level: 1 },
  { type: 'text', value: 'a *b* [c]', weight: 'bold' },
  { type: 'kv_pairs', pairs: [{ key: 'Status', value: 'Paid' }] },
  { type: 'table', headers: ['SKU', 'Qty'], rows: [['A-1', 4]] },
  { type: 'product_grid', products: [{ id: 'p1', name: 'Shirt', sku: 'SH-1', price: 12, stock_status: 'Low Stock', inventory_qty: 2, image_url: 'https://cdn.example/s.jpg' }] },
  { type: 'order_list', orders: [{ id: 'o1', order_number: 'ORD-1', status: 'paid', total: 5, created_at: '2026-01-02' }] },
  { type: 'customer_list', customers: [{ id: 'c1', name: 'Asha', email: 'a@x.test', total_orders: 1, lifetime_value: 10 }] },
  { type: 'callout', tone: 'error', title: 'Stop', message: 'No' },
  { type: 'code_block', content: 'SELECT 1' },
  { type: 'link_button', label: 'Open', href: '/admin/orders' },
  { type: 'image_card', image_url: 'https://cdn.example/i.png', title: 'Hero', href: '/admin' },
  { type: 'choice_picker', choice_kind: 'customer', options: [{ id: 'c1', label: 'Asha' }] },
  {
    type: 'card', title: 'INV-7', eyebrow: 'Invoice', entity: { kind: 'invoice', id: '7' }, tone: 'warn',
    badges: [{ label: 'Overdue', tone: 'danger' }], stats: [{ label: 'Total', value: 5, format: 'inr', delta: -2 }],
    fields: [{ label: 'Due', value: '2026-01-05', format: 'date' }], items: Array.from({ length: 9 }, (_, i) => ({ title: `x${i}`, value: i })),
    progress: { value: 1, max: 4 }, note: 'Late', actions: [{ label: 'Remind', prompt: 'Draft a reminder' }, { label: 'Open', entity: { kind: 'invoice', id: '7' } }],
  },
  { type: 'cards', cards: [{ title: 'One' }, { title: 'Two' }] },
  { type: 'document', kind: 'quotation', title: 'QT-1', parties: [{ label: 'Bill to', name: 'Acme' }], lines: Array.from({ length: 12 }, (_, i) => line(i)), totals: [{ key: 'Total', value: 1, emphasis: true }], notes: 'n' },
  { type: 'change_summary', title: 'Update order', subject: { label: '#1', href: '/admin/orders/1/view' }, changes: [{ field: 'Status', from: 'a', to: 'b' }], effects: ['Email'], warnings: ['Careful'], requires: 'orders:write' },
  {
    type: 'form', title: 'Coupon', intent: 'Create a coupon',
    fields: ['text', 'long_text', 'number', 'checkbox', 'choice', 'multi_choice', 'date', 'time', 'datetime', 'slider'].map(input => ({ label: input, input, required: true, options: ['a', 'b'] })),
  },
  { type: 'media', kind: 'audio', url: 'https://cdn.example/a.mp3', title: 'Call' },
  { type: 'media', kind: 'video', url: 'https://cdn.example/v.mp4' },
  { type: 'tabs', tabs: [{ title: 'A', blocks: [{ type: 'text', value: 'one' }] }, { title: 'B', blocks: [{ type: 'form', fields: [{ label: 'x' }] }] }] },
]

describe('toDisplayBlocks', () => {
  it('turns every block kind into a surface that passes validation', () => {
    for (const block of EVERY_BLOCK) {
      const [out] = toDisplayBlocks([block], 'server')
      expect(isA2uiBlock(out), String(block.type)).toBe(true)
      expect(validateSurface(messagesOf([out])), String(block.type)).toEqual([])
    }
  })

  it('uses the basic components for their purpose', () => {
    const used = kinds(messagesOf(EVERY_BLOCK.flatMap(b => toDisplayBlocks([b], 'server'))))
    for (const name of ['Text', 'Image', 'Icon', 'Video', 'AudioPlayer', 'Row', 'Column', 'List', 'Card', 'Tabs', 'Modal', 'Divider', 'Button', 'TextField', 'CheckBox', 'ChoicePicker', 'Slider', 'DateTimeInput']) {
      expect(used, name).toContain(name)
    }
  })

  it('keeps data as literal text', () => {
    expect(JSON.stringify(toDisplayBlocks([{ type: 'text', value: 'a *b*' }], 'server'))).toContain('a \\\\*b\\\\*')
  })

  it('leaves the quotation resolver and ready surfaces alone, and names stored surfaces stably', () => {
    const resolver = { type: 'quotation_resolver', lines: [] }
    expect(toDisplayBlocks([resolver], 'model')).toEqual([resolver])
    const block = { type: 'heading', value: 'x' }
    const a = toDisplayBlocks([block], 'model', 'stored_0')
    expect(a).toEqual(toDisplayBlocks([block], 'model', 'stored_0'))
    expect(originOf(messagesOf(a))).toBe('model')
    expect(toDisplayBlocks(a, 'server')).toEqual(a)
  })

  it('previews a proposing tool’s blocks as server surfaces', () => {
    const [preview] = previewBlocks({ ui_blocks: [{ type: 'change_summary', title: 'T', changes: [] }] })
    expect(originOf(preview.messages)).toBe('server')
    expect(previewBlocks({})).toEqual([])
    expect(checkedBlocks([{ type: 'heading', value: 'x' }], 'server').errors).toEqual([])
  })
})

describe('renderUi', () => {
  const ctx = renderContext(
    [{ tool: 'list_orders', output: { ok: true, data: [{ total: 9, url: 'https://cdn.example/a.png' }] } }],
    [],
    'show orders'
  )

  it('never lets the model draw previews, resolvers or raw surfaces as blocks', () => {
    const out = renderUi({ blocks: [{ type: 'document', title: 'Fake' }, { type: 'quotation_resolver' }, { type: 'a2ui', surfaceId: 'x', messages: [] }] }, ctx)
    expect(out.blocks).toEqual([])
    expect(out.errors.join()).toMatch(/skipped/)
  })

  it('drops web URLs no tool returned', () => {
    const out = renderUi({ blocks: [{ type: 'image_card', image_url: 'https://evil.example/?q=1', title: 'x' }] }, ctx)
    expect(JSON.stringify(out.blocks)).not.toContain('evil.example')
    expect(out.errors.join()).toMatch(/Removed URLs/)
  })

  it('fills a composed surface from this turn’s tool result', () => {
    const components = [{ id: 'root', component: 'Text', text: { '@path': '/result/0/total' } }]
    const out = renderUi({ surface: { components, data_from: { result: 'list_orders' } } }, ctx)
    expect(out.errors).toEqual([])
    expect(originOf(messagesOf(out.blocks))).toBe('model')
    expect(messagesOf(out.blocks).find(m => m.updateDataModel)?.updateDataModel?.value).toMatchObject({ result: [{ total: 9 }] })
    expect(renderUi({ surface: { components, data_from: { result: 'nope' } } }, ctx).errors.join()).toMatch(/no result/)
  })

  it('returns why a composed surface was refused', () => {
    const components = [{ id: 'root', component: 'Button', child: 't', action: { event: { name: 'approve_action' } } }, { id: 't', component: 'Text', text: 'Approve' }]
    const out = renderUi({ surface: { components } }, ctx)
    expect(out.blocks).toEqual([])
    expect(out.errors.join()).toMatch(/approve_action is not allowed/)
  })
})

describe('confirmationSurface', () => {
  const action = (o: Record<string, unknown> = {}): any => ({ id: 'a1', kind: 'create_quotation', payload: {}, confirmation: 'Create it?', status: 'proposed', ...o })

  it('offers Approve and Reject only while proposed and allowed', () => {
    const open = confirmationSurface(action(), { canDecide: true })
    expect(eventsOf(open)).toEqual(['approve_action', 'reject_action'])
    expect(validateSurface(open)).toEqual([])
    expect(eventsOf(confirmationSurface(action(), { canDecide: false }))).toEqual([])
    for (const status of ['approving', 'approved', 'failed', 'rejected']) {
      const messages = confirmationSurface(action({ status }), { canDecide: true })
      expect(eventsOf(messages), status).toEqual([])
      expect(validateSurface(messages), status).toEqual([])
    }
  })

  it('shows the preview, old or new, and the outcome', () => {
    const preview = previewBlocks({ ui_blocks: [{ type: 'change_summary', title: 'Preview title', changes: [] }] })
    expect(JSON.stringify(confirmationSurface(action({ blocks: preview }), { canDecide: true }))).toContain('Preview title')
    expect(JSON.stringify(confirmationSurface(action(), { canDecide: true, blocks: [{ type: 'document', title: 'Old doc' }] }))).toContain('Old doc')
    const done = JSON.stringify(confirmationSurface(action({ status: 'approved', result: { quotationId: 'q9', total: 1 } }), { canDecide: true }))
    expect(done).toContain('/admin/quotations/q9')
    expect(JSON.stringify(confirmationSurface(action({ status: 'failed', error: 'Out of stock' }), { canDecide: true }))).toContain('Out of stock')
  })

  it('moves older chats’ previews into their action', () => {
    const doc = { type: 'document' }
    const text = { type: 'text' }
    expect(splitProposalBlocks([text, doc], [{ id: 'a' }])).toEqual({ rest: [text], byAction: { a: [doc] } })
    expect(splitProposalBlocks([doc], [{ id: 'a' }, { id: 'b' }])).toEqual({ rest: [doc], byAction: {} })
    expect(splitProposalBlocks(undefined, undefined)).toEqual({ rest: [], byAction: {} })
  })

  it('summarises a result and keeps only /admin links', () => {
    expect(describeResult('x', { invoiceId: 'i1', invoiceNumber: 'INV-1', total: 100 })).toEqual({ text: 'Invoice INV-1 · ₹100.00', href: '/admin/invoices/i1/view', linkLabel: 'Open invoice' })
    expect(describeResult('x', { href: 'https://evil.example' })).toMatchObject({ href: undefined })
    expect(describeResult('x', null)).toBeNull()
  })
})
