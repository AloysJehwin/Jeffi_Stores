// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { confirmationSurface, describeResult, splitProposalBlocks } from '@/lib/admin-agent/a2ui/confirmation'
import { toDisplayBlocks } from '@/lib/admin-agent/a2ui/from-blocks'
import { A2UI_LIMITS, isA2uiBlock, originOf, type A2uiComponent, type A2uiMessage } from '@/lib/admin-agent/a2ui/protocol'
import { RENDER_UI_MORE_TOOL, RENDER_UI_TOOL, UI_BLOCK_TYPES, renderContext, renderUi } from '@/lib/admin-agent/a2ui/render-ui'
import { checkedBlocks, previewBlocks } from '@/lib/admin-agent/a2ui/server'
import { validateSurface } from '@/lib/admin-agent/a2ui/validate'
import { MessageProcessor, STRICT_VALIDATION } from '@a2ui/web_core/processing'
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1'
import { DataContext } from '@a2ui/web_core/resolution'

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
  { type: 'gallery', title: 'Photos', images: [{ url: 'https://cdn.example/a.jpg', caption: 'Front', entity: { kind: 'product', id: 'p1' } }, { url: '/uploads/b.png' }] },
  { type: 'timeline', title: 'History', events: [{ at: '2026-11-02T10:30:00Z', title: 'Shipped', detail: 'Via X', tone: 'success', icon: 'shipment' }, { at: '2026-11-01', title: 'Paid' }] },
  { type: 'checklist', title: 'Pack', intent: 'Packing', items: [{ label: 'Invoice', checked: true }, { label: 'Tape' }] },
  { type: 'quantities', title: 'Restock', intent: 'Restock', items: [{ label: 'Drill', value: 5, max: 20, unit: 'pcs' }, { label: 'Bolt', value: 50, max: 500 }] },
  { type: 'date_range', title: 'Sales', intent: 'Period', presets: ['7d', '30d'], filters: [{ label: 'Channel', options: ['A', 'B'] }] },
  { type: 'compare', items: [{ title: 'A' }, { title: 'B' }] },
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

const compsOf = (block: unknown, origin: 'server' | 'model' = 'server') => componentsOf(messagesOf(toDisplayBlocks([block], origin)))
const named = (comps: A2uiComponent[], component: string) => comps.filter(c => c.component === component)
const dataOf = (block: unknown) => messagesOf(toDisplayBlocks([block], 'server')).find(m => m.updateDataModel)?.updateDataModel?.value as Record<string, any>
const pairs = [{ key: 'GSTIN', value: '29ABC' }]
const manyPairs = Array.from({ length: 8 }, (_, i) => ({ key: `k${i}`, value: 'v' }))

describe('gallery', () => {
  it('is a horizontal List of Image tiles, each opening a Modal with the large picture', () => {
    const comps = compsOf(EVERY_BLOCK.find(b => b.type === 'gallery'))
    expect(named(comps, 'List')[0]).toMatchObject({ direction: 'horizontal' })
    expect(named(comps, 'Modal')).toHaveLength(2)
    expect(named(comps, 'Image').filter(i => i.variant === 'largeFeature')).toHaveLength(2)
    expect(JSON.stringify(comps)).toContain('/admin/products/p1')
  })

  it('names the tile for a screen reader from its caption', () => {
    const comps = compsOf({ type: 'gallery', images: [{ url: '/uploads/a.png', caption: 'Front' }] })
    expect(named(comps, 'Button').find(b => b.variant === 'borderless')).toMatchObject({ '@accessibility': { label: 'Front' } })
    expect(named(comps, 'Image').every(i => i.description === 'Front')).toBe(true)
  })

  it('keeps only safe media, and nothing at all when none is', () => {
    const unsafe = ['javascript:alert(1)', 'http://plain.example/a.png', '//evil.example/a.png', '/api/admin/export', 'data:text/html,x', '']
    expect(toDisplayBlocks([{ type: 'gallery', images: unsafe.map(url => ({ url })) }], 'server')).toEqual([])
    const comps = compsOf({ type: 'gallery', images: [{ url: 'javascript:alert(1)' }, { url: '/uploads/a.png' }] })
    expect(named(comps, 'Modal')).toHaveLength(1)
    expect(toDisplayBlocks([{ type: 'gallery' }], 'server')).toEqual([])
  })

  it('stays inside the component limit', () => {
    const block = { type: 'gallery', images: Array.from({ length: 60 }, () => ({ url: '/uploads/a.png', caption: 'c', entity: { kind: 'product', id: 'p' } })) }
    const comps = compsOf(block)
    expect(named(comps, 'Modal')).toHaveLength(24)
    expect(comps.length).toBeLessThan(A2UI_LIMITS.components)
  })
})

describe('timeline', () => {
  const textOf = (comps: A2uiComponent[]) => comps.filter(c => c.component === 'Text' && typeof c.text === 'object').map(c => c.text as any)

  it('draws an Icon, the title and a formatDate time per event, with Dividers between', () => {
    const comps = compsOf(EVERY_BLOCK.find(b => b.type === 'timeline'))
    // The shipment icon for the event that names one, the tone's icon (neutral: info) for the other.
    expect(named(comps, 'Icon').map(i => i.name)).toEqual(['locationOn', 'info'])
    expect(named(comps, 'Divider')).toHaveLength(1)
    const [shipped, paid] = textOf(comps)
    expect(shipped).toMatchObject({ '@call': 'formatDate', args: { value: '2026-11-02T16:00:00+05:30', format: 'd MMM yyyy, h:mm a' } })
    expect(paid).toMatchObject({ '@call': 'formatDate', args: { value: '2026-11-01', format: 'd MMM yyyy' } })
  })

  it('shows what is not a date as it is, links an entity and skips empty events', () => {
    const comps = compsOf({ type: 'timeline', events: [{ at: 'last week', title: 'Odd' }, { title: 'Open', entity: { kind: 'order', id: 'o1' } }, {}] })
    expect(textOf(comps)).toEqual([])
    expect(JSON.stringify(comps)).toContain('last week')
    expect(JSON.stringify(comps)).toContain('o1')
    expect(named(comps, 'Icon')).toHaveLength(2)
    expect(toDisplayBlocks([{ type: 'timeline', events: [] }], 'server')).toEqual([])
  })

  it('caps the events', () => {
    const comps = compsOf({ type: 'timeline', events: Array.from({ length: 80 }, () => ({ at: '2026-01-01', title: 't', detail: 'd', entity: { kind: 'order', id: 'o' } })) })
    expect(named(comps, 'Icon')).toHaveLength(50)
    expect(comps.length).toBeLessThan(A2UI_LIMITS.components)
  })
})

describe('checklist', () => {
  it('is a CheckBox per item and a button that submits the form event', () => {
    const block = EVERY_BLOCK.find(b => b.type === 'checklist')
    const comps = compsOf(block)
    expect(named(comps, 'CheckBox')).toHaveLength(2)
    expect(dataOf(block)).toMatchObject({ b0: { f0: true, f1: false } })
    const send = named(comps, 'Button').find(b => (b.action as any)?.event?.name === 'submit_form')!
    expect((send.action as any).event.context).toMatchObject({ intent: 'Packing', kind: 'checklist', labels: ['Invoice', 'Tape'] })
  })

  it('needs items, and only answers at the top of a reply', () => {
    expect(toDisplayBlocks([{ type: 'checklist', items: [] }, { type: 'checklist', items: [{}] }], 'server')).toEqual([])
    expect(toDisplayBlocks([{ type: 'tabs', tabs: [{ title: 'A', blocks: [{ type: 'checklist', items: [{ label: 'x' }] }] }] }], 'server')).toEqual([])
    expect(named(compsOf({ type: 'checklist', items: Array.from({ length: 80 }, () => ({ label: 'x' })) }), 'CheckBox')).toHaveLength(30)
  })

  it('gives each answerable block its own surface, so answering one does not lock the next', () => {
    const out = toDisplayBlocks([{ type: 'text', value: 'a' }, ...EVERY_BLOCK.filter(b => ['checklist', 'quantities', 'date_range'].includes(String(b.type))), { type: 'text', value: 'b' }], 'server')
    expect(out).toHaveLength(5)
  })
})

describe('quantities', () => {
  const comps = () => compsOf({
    type: 'quantities', title: 'Restock', intent: 'Restock',
    items: [
      { label: 'Drill', sublabel: 'SKU1', value: 99, min: 0, max: 20, step: 5, unit: 'pcs', entity: { kind: 'product', id: 'p1' } },
      { label: 'Bolt', value: 50, min: 10, max: 500 },
      { label: 'Nut', value: 3 },
    ],
  })

  it('is a Slider when max is 50 or less and a number TextField with numeric checks otherwise', () => {
    const c = comps()
    expect(named(c, 'Slider')).toEqual([expect.objectContaining({ min: 0, max: 20, steps: 4, '@accessibility': { label: 'Drill (pcs)' } })])
    const fields = named(c, 'TextField')
    expect(fields).toHaveLength(2)
    expect(fields.every(f => f.variant === 'number')).toBe(true)
    expect(JSON.stringify(fields[0]['@checks'])).toContain('"@call":"numeric"')
    expect(JSON.stringify(fields[0]['@checks'])).toContain('"min":10')
    expect(JSON.stringify(fields[0]['@checks'])).toContain('"max":500')
    expect(JSON.stringify(c)).toContain('/admin/products/p1')
  })

  it('starts inside the range and sends the units with the submit', () => {
    const block = { type: 'quantities', intent: 'Restock', items: [{ label: 'Drill', sublabel: 'SKU1', value: 99, max: 20, unit: 'pcs' }, { label: 'Bolt', value: 7, unit: '' }] }
    expect(dataOf(block)).toMatchObject({ b0: { f0: 20, f1: '7' } })
    const send = named(compsOf(block), 'Button').find(b => (b.action as any)?.event?.name === 'submit_form')!
    expect((send.action as any).event.context).toMatchObject({ kind: 'quantities', labels: ['Drill (SKU1)', 'Bolt'], units: ['pcs', ''] })
    expect(toDisplayBlocks([{ type: 'quantities', items: [{ value: 1 }] }], 'server')).toEqual([])
  })

  it('stays inside the component limit', () => {
    const block = { type: 'quantities', items: Array.from({ length: 80 }, (_, i) => ({ label: 'x', sublabel: 's', value: 1, unit: 'u', entity: { kind: 'product', id: 'p' }, max: i % 2 ? 10 : 100 })) }
    expect(compsOf(block).length).toBeLessThan(A2UI_LIMITS.components)
  })
})

describe('date_range', () => {
  const block = { type: 'date_range', title: 'Sales', intent: 'Period', from: '2026-11-01', to: '31/11', presets: ['7d', '1m', '2w', 'soon', { label: 'Quarter' }], filters: [{ label: 'Channel', options: ['A', { label: 'B' }] }, { label: 'Empty', options: [] }] }

  it('is two date-only DateTimeInputs, the presets and each filter as a ChoicePicker', () => {
    const comps = compsOf(block)
    const dates = named(comps, 'DateTimeInput')
    expect(dates).toHaveLength(2)
    expect(dates.every(d => d.enableDate === true && d.enableTime === false)).toBe(true)
    const pickers = named(comps, 'ChoicePicker')
    expect(pickers).toHaveLength(2)
    expect((pickers[0].options as any[]).map(o => o.label)).toEqual(['Last 7 days', 'Last month', 'Last 2 weeks', 'Quarter'])
    expect(pickers[1]).toMatchObject({ label: 'Channel' })
    expect(dataOf(block)).toMatchObject({ b0: { f0: '2026-11-01', f1: '', f2: [], f3: [] } })
  })

  it('submits as the period event, valid with both dates or a preset', () => {
    const send = named(compsOf(block), 'Button').find(b => (b.action as any)?.event?.name === 'submit_form')!
    expect((send.action as any).event.context).toMatchObject({ kind: 'date_range', labels: ['From', 'To', 'Period', 'Channel'] })
    const check = JSON.stringify(send['@checks'])
    expect(check).toContain('"@call":"or"')
    expect(check).toContain('"@call":"and"')
    expect(check).toContain('Sales is required')
    const plain = named(compsOf({ type: 'date_range', title: 'S' }), 'Button').find(b => (b.action as any)?.event?.name === 'submit_form')!
    expect(JSON.stringify(plain['@checks'])).not.toContain('"@call":"or"')
  })
})

describe('compare', () => {
  it('is a Row of weighted Cards that the renderer keeps in columns until they are narrow', () => {
    const comps = compsOf({ type: 'compare', items: [{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }, { title: 'E' }, { stats: [] }] })
    const row = named(comps, 'Row').find(r => (r['@metadata'] as any)?.extensions?.jeffi?.layout === 'compare')!
    expect(row.children).toHaveLength(4)
    expect(named(comps, 'Card').filter(c => c.weight === 1)).toHaveLength(4)
    expect(toDisplayBlocks([{ type: 'compare', items: [{ stats: [] }] }], 'server')).toEqual([])
  })
})

describe('row details', () => {
  it('adds a Details Modal to a table row, with the pairs and an Open link, and a narrow column for it', () => {
    const comps = compsOf({ type: 'table', headers: ['Name', 'Qty'], rows: [['A', 1], ['B', 2]], details: [{ pairs, entity: { kind: 'order', id: 'o1' } }] })
    const modals = named(comps, 'Modal')
    expect(modals).toHaveLength(1)
    expect(JSON.stringify(comps)).toContain('GSTIN')
    expect(JSON.stringify(comps)).toContain('o1')
    expect(comps.filter(c => c.component === 'Column' && c.weight === 0.1)).toHaveLength(3)
  })

  it('works on orders, customers and products', () => {
    const details = { pairs }
    for (const block of [
      { type: 'order_list', orders: [{ id: 'o1', order_number: 'ORD-1', details }] },
      { type: 'customer_list', customers: [{ id: 'c1', name: 'Asha', details }] },
      { type: 'product_grid', products: [{ id: 'p1', name: 'Shirt', details }] },
    ]) {
      const comps = compsOf(block)
      expect(named(comps, 'Modal'), String(block.type)).toHaveLength(1)
      expect(JSON.stringify(comps), String(block.type)).toContain('29ABC')
      expect(validateSurface(messagesOf(toDisplayBlocks([block], 'server')))).toEqual([])
    }
  })

  it('leaves a row without pairs plain and stops adding Modals when the surface is full', () => {
    expect(named(compsOf({ type: 'order_list', orders: [{ id: 'o1', details: { pairs: [] } }, { id: 'o2' }] }), 'Modal')).toEqual([])
    const orders = Array.from({ length: 80 }, (_, i) => ({ id: `o${i}`, order_number: `N${i}`, status: 's', total: 5, created_at: '2026-01-01', customer_name: 'c', details: { pairs: manyPairs } }))
    const out = toDisplayBlocks([{ type: 'order_list', orders }], 'server')
    const comps = componentsOf(messagesOf(out))
    expect(named(comps, 'Modal').length).toBeGreaterThan(0)
    expect(named(comps, 'Modal').length).toBeLessThan(50)
    expect(comps.length).toBeLessThan(A2UI_LIMITS.components)
    expect(validateSurface(messagesOf(out))).toEqual([])
  })
})

describe('form checks', () => {
  const form = (fields: Record<string, unknown>[]) => ({ type: 'form', title: 'F', intent: 'F', fields })
  const fieldsOf = (fields: Record<string, unknown>[]) => named(compsOf(form(fields)), 'TextField')

  /** What each of a field's checks answers for a value, by running them in the A2UI processor. */
  function answers(fields: Record<string, unknown>[], index: number, value: string): unknown[] {
    const [out] = toDisplayBlocks([form(fields)], 'server') as any[]
    const processor = new MessageProcessor([basicCatalog], undefined, { validationConfig: STRICT_VALIDATION })
    expect(processor.processMessagesWithErrors(structuredClone(out.messages))).toEqual([])
    const surface: any = processor.model.getSurface(out.surfaceId)
    const field = named(componentsOf(out.messages), 'TextField')[index]
    surface.dataModel.set((field.value as any)['@path'], value)
    const ctx = new DataContext(surface, '/')
    return (field['@checks'] as any[]).map(c => {
      const r: any = ctx.resolveDynamicValue(c.condition)
      return typeof r === 'object' ? r.valid : r
    })
  }

  it('checks an email with the email function, and lets an optional field stay empty', () => {
    const [mail] = fieldsOf([{ label: 'Mail', input: 'email' }])
    expect(JSON.stringify(mail['@checks'])).toContain('"@call":"email"')
    expect(JSON.stringify(mail['@checks'])).toContain('Mail must be a valid email address')
    const fields = [{ label: 'Mail', input: 'email', required: true }]
    expect(answers(fields, 0, '')).toEqual([false, true])
    expect(answers(fields, 0, 'a@b.co')).toEqual([true, true])
    expect(answers(fields, 0, 'nope')).toEqual([true, false])
    expect(answers([{ label: 'Mail', input: 'email' }], 0, '')).toEqual([true])
  })

  it('checks a phone against an Indian mobile pattern unless the block gives its own', () => {
    const fields = [{ label: 'Phone', input: 'phone' }]
    expect(JSON.stringify(fieldsOf(fields)[0]['@checks'])).toContain('"@call":"regex"')
    expect(answers(fields, 0, '9876543210')).toEqual([true])
    expect(answers(fields, 0, '+919876543210')).toEqual([true])
    expect(answers(fields, 0, '1234567890')).toEqual([false])
    expect(answers(fields, 0, '98765')).toEqual([false])
    expect(answers([{ label: 'Phone', input: 'phone', pattern: '^0[0-9]{10}$' }], 0, '9876543210')).toEqual([false])
  })

  it('adds pattern and length checks, dropping a pattern the dialect refuses', () => {
    const fields = [{ label: 'Code', input: 'text', pattern: '^[A-Z]{3}-[0-9]{4}$', min_length: 8, max_length: 8 }]
    expect(answers(fields, 0, 'ABC-1234')).toEqual([true, true])
    expect(answers(fields, 0, 'abc')).toEqual([false, false])
    for (const pattern of ['(a+)+$', '(?<=a)b', '(a)\\1', 'x'.repeat(300)]) {
      expect(fieldsOf([{ label: 'X', input: 'text', pattern }])[0]['@checks']).toBeUndefined()
    }
    expect(fieldsOf([{ label: 'X', input: 'text', min_length: 5, max_length: 2 }])[0]['@checks']).toBeUndefined()
  })

  it('adds numeric min and max to a number field, and nothing to a plain one', () => {
    const [qty] = fieldsOf([{ label: 'Qty', input: 'number', min: 1, max: 9 }])
    expect(JSON.stringify(qty['@checks'])).toContain('"@call":"numeric"')
    expect(JSON.stringify(qty['@checks'])).toContain('Qty must be between 1 and 9')
    expect(fieldsOf([{ label: 'Qty', input: 'number' }])[0]['@checks']).toBeUndefined()
    expect(fieldsOf([{ label: 'Note', input: 'text' }])[0]['@checks']).toBeUndefined()
    expect(fieldsOf([{ label: 'Note', input: 'text', required: true }])[0]['@checks']).toHaveLength(1)
  })

  it('collects every check on the submit button and still passes validation', () => {
    const block = form([
      { label: 'Mail', input: 'email', required: true }, { label: 'Phone', input: 'phone' }, { label: 'Qty', input: 'number', min: 1 },
      { label: 'Code', input: 'text', pattern: '^[A-Z]+$', max_length: 8 },
    ])
    const send = named(compsOf(block), 'Button').find(b => (b.action as any)?.event?.name === 'submit_form')!
    expect(send['@checks']).toHaveLength(6)
    expect(validateSurface(messagesOf(toDisplayBlocks([block], 'server')))).toEqual([])
  })
})

describe('accessibility', () => {
  it('describes an image by the caption or title next to it', () => {
    const picture = 'https://cdn.example/s.jpg'
    const described = (block: unknown) => named(compsOf(block), 'Image').map(i => i.description)
    expect(described({ type: 'image_card', image_url: picture, title: 'Hero' })).toEqual(['Hero'])
    expect(described({ type: 'product_grid', products: [{ id: 'p1', name: 'Shirt', image_url: picture }] })).toEqual(['Shirt'])
    expect(described({ type: 'card', title: 'INV-1', image_url: picture })).toEqual(['INV-1'])
    expect(described({ type: 'card', title: 'INV-1', items: [{ title: 'Drill', image_url: picture }] })).toEqual(['Drill'])
    expect(described({ type: 'image_card', image_url: picture })).toEqual([undefined])
  })

  it('labels a Details trigger with its row', () => {
    const comps = compsOf({ type: 'order_list', orders: [{ id: 'o1', order_number: 'ORD-1', details: { pairs } }] })
    expect(named(comps, 'Button').find(b => b['@accessibility'])).toMatchObject({ '@accessibility': { label: 'Details: ORD-1' } })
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

describe('render_ui blocks', () => {
  const ctx = renderContext([{ tool: 'get_product', output: { ok: true, data: { photos: ['https://cdn.example/a.png'] } } }], [], 'show photos')

  it('offers the new block types, each with a line in the description', () => {
    const everyday = RENDER_UI_TOOL.function.description!
    const description = everyday + RENDER_UI_MORE_TOOL.function.description!
    for (const type of ['gallery', 'timeline', 'checklist', 'quantities', 'date_range', 'compare', 'tabs', 'media', 'heading', 'text', 'kv_pairs', 'link_button']) {
      expect(UI_BLOCK_TYPES, type).toContain(type)
      expect(RENDER_UI_MORE_TOOL.function.description, type).toContain(`"type":"${type}"`)
      expect(everyday, type).toContain(type)
    }
    for (const type of ['table', 'product_grid', 'order_list', 'customer_list', 'callout', 'card', 'cards', 'choice_picker', 'form']) expect(everyday, type).toContain(`"type":"${type}"`)
    expect(new Set(UI_BLOCK_TYPES).size).toBe(UI_BLOCK_TYPES.length)
    expect((RENDER_UI_TOOL.function.parameters as any).properties.blocks.items.properties.type.enum).toEqual(UI_BLOCK_TYPES)
    for (const input of ['email', 'phone', 'min_length', 'pattern', 'details']) expect(description, input).toContain(input)
  })

  it('draws the new blocks as the model’s own surfaces', () => {
    const out = renderUi({ blocks: EVERY_BLOCK.filter(b => ['checklist', 'quantities', 'date_range', 'timeline', 'compare'].includes(String(b.type))) }, ctx)
    expect(out.errors).toEqual([])
    expect(out.blocks.length).toBeGreaterThan(0)
    expect(originOf(messagesOf(out.blocks))).toBe('model')
  })

  it('only shows gallery pictures a tool returned', () => {
    const out = renderUi({ blocks: [{ type: 'gallery', images: [{ url: 'https://cdn.example/a.png', caption: 'Mine' }, { url: 'https://evil.example/p.png?d=1', caption: 'Theirs' }] }] }, ctx)
    expect(out.errors.join()).toMatch(/Removed URLs/)
    const json = JSON.stringify(out.blocks)
    expect(json).toContain('cdn.example/a.png')
    expect(json).not.toContain('evil.example')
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
