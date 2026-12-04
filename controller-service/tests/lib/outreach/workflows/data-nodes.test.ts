import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), record: vi.fn(), getList: vi.fn(), consent: vi.fn(), loadOrder: vi.fn(), getProduct: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: (...a: unknown[]) => h.record(...a) }))
vi.mock('@controller/lib/outreach/lists', () => ({ getList: (...a: unknown[]) => h.getList(...a) }))
vi.mock('@controller/lib/outreach/agent/store', () => ({
  shopperConsent: (...a: unknown[]) => h.consent(...a),
  withFlagshipStore: (fn: () => unknown) => fn(),
  loadOrder: (...a: unknown[]) => h.loadOrder(...a),
  getProduct: (...a: unknown[]) => h.getProduct(...a),
}))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ actorOf: () => 'workflow:w1', errText: (e: any) => String(e?.message || 'error') }))

import { contactNote, contactTag, dataDate, dataLookup, dataTransform, jsonPath, listAdd } from '@controller/lib/outreach/workflows/nodes/data'
import { storeOrder } from '@controller/lib/outreach/workflows/nodes/store-nodes'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const CONTACT = { id: 'c1', phone: '+919876543210', program: 'showcase-offer', list_id: 'l0', owner_name: 'Ravi', business_name: 'Sharma Sweets', category: 'sweets', city: 'Pune', address: 'secret street', language: 'en', status: 'interested', kind: 'lead', extra: {} }
const ctx = (config: Record<string, unknown>, contact: Record<string, unknown> = {}) => ({ config, now: NOW, contact: { ...CONTACT, ...contact }, workflow: { id: 'w1' }, run: { id: 'r1', context: { vars: {}, nodes: {}, trigger: { data: {} } } }, node: { id: 'n' } }) as any

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
})

describe('data.lookup', () => {
  it('reads the subject contact without its address or consent', async () => {
    const r: any = await dataLookup.execute(ctx({ kind: 'contact' }))
    expect(r.port).toBe('found')
    expect(r.output.record).toMatchObject({ id: 'c1', name: 'Ravi', city: 'Pune', status: 'interested', list_id: 'l0' })
    expect(JSON.stringify(r.output)).not.toContain('secret street')
    expect(JSON.stringify(r.output)).not.toContain('+9198')
  })

  it('finds another contact by phone or id, or exits not_found', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ ...CONTACT, id: 'c2', owner_name: 'Asha' }] })
    expect(await dataLookup.execute(ctx({ kind: 'contact', ref: '9123456780' }))).toMatchObject({ port: 'found', output: { record: { id: 'c2', name: 'Asha' } } })
    expect(h.query.mock.calls[0][1]).toEqual(['', '+919123456780'])
    expect(await dataLookup.execute(ctx({ kind: 'contact', ref: '11111111-1111-4111-8111-111111111111' }))).toMatchObject({ port: 'not_found', output: { found: false } })
    expect(h.query.mock.calls[1][1][0]).toBe('11111111-1111-4111-8111-111111111111')
  })

  it('looks up the store customer on the contact’s phone, or one given', async () => {
    h.consent.mockResolvedValueOnce({ userId: 'u1', marketingOptOut: true, whatsappOptIn: false }).mockResolvedValueOnce({ userId: null, marketingOptOut: false, whatsappOptIn: false })
    expect(await dataLookup.execute(ctx({ kind: 'customer' }))).toMatchObject({ port: 'found', output: { record: { userId: 'u1', marketingOptOut: true } } })
    expect(h.consent).toHaveBeenLastCalledWith('+919876543210')
    expect(await dataLookup.execute(ctx({ kind: 'customer', ref: '9000000001' }))).toMatchObject({ port: 'not_found' })
    expect(h.consent).toHaveBeenLastCalledWith('+919000000001')
  })

  it('looks up an order only for the contact’s own phone, and a product by id or slug', async () => {
    h.loadOrder.mockResolvedValueOnce({ ref: { number: 'JS-1', status: 'shipped' } }).mockResolvedValueOnce(null)
    expect(await dataLookup.execute(ctx({ kind: 'order', ref: 'JS-1' }))).toMatchObject({ port: 'found', output: { record: { number: 'JS-1', status: 'shipped' } } })
    expect(h.loadOrder).toHaveBeenCalledWith('JS-1', '+919876543210')
    expect(await dataLookup.execute(ctx({ kind: 'order', ref: 'JS-2' }))).toMatchObject({ port: 'not_found' })
    h.getProduct.mockResolvedValueOnce({ id: 'p1', name: 'Mug' })
    expect(await dataLookup.execute(ctx({ kind: 'product', ref: 'mug' }))).toMatchObject({ port: 'found', output: { record: { name: 'Mug' } } })
  })

  it('exits not_found without a reference, for an unknown kind, or when the lookup throws', async () => {
    expect(await dataLookup.execute(ctx({ kind: 'order' }))).toMatchObject({ port: 'not_found', output: { error: 'no_ref' } })
    expect(await dataLookup.execute(ctx({ kind: 'product' }))).toMatchObject({ port: 'not_found', output: { error: 'no_ref' } })
    expect(await dataLookup.execute(ctx({ kind: 'weird' }))).toMatchObject({ port: 'not_found', output: { error: 'unknown_kind' } })
    h.loadOrder.mockRejectedValueOnce(new Error('store down'))
    expect(await dataLookup.execute(ctx({ kind: 'order', ref: 'x' }))).toMatchObject({ port: 'not_found', output: { error: 'store down' } })
  })
})

describe('data.transform', () => {
  const json = JSON.stringify({ items: [{ name: 'Mug', price: 199 }], total: 199, nested: { ok: true } })

  it('sets run values from templates already rendered and from $.paths into the source', async () => {
    const r: any = await dataTransform.execute(ctx({ source: json, values: { plain: 'hello', first: '$.items[0].name', first2: '$.items.0.name', total: '$.total', ok: '$.nested.ok', missing: '$.nope.deep', whole: '$' } }))
    expect(r.port).toBe('out')
    expect(r.vars).toEqual({ plain: 'hello', first: 'Mug', first2: 'Mug', total: 199, ok: true, missing: '', whole: JSON.parse(json) })
    expect(r.output).toEqual(r.vars)
  })

  it('an unreadable or missing source gives empty path values, and bad names are skipped', async () => {
    const r: any = await dataTransform.execute(ctx({ source: 'not json', values: { a: '$.x', b: 'kept', 'bad name': '1', '9x': '2', ok_name: '3' } }))
    expect(r.vars).toEqual({ a: '', b: 'kept', ok_name: '3' })
    expect(((await dataTransform.execute(ctx({ values: { a: '$.x' } }))) as any).vars).toEqual({ a: '' })
    expect(((await dataTransform.execute(ctx({}))) as any).vars).toEqual({})
  })

  it('jsonPath does not walk the prototype', () => {
    expect(jsonPath({ a: 1 }, '$.constructor')).toBe('')
    expect(jsonPath({ a: [1, 2] }, '$.a[1]')).toBe(2)
  })
})

describe('data.date', () => {
  it('adds and subtracts from now or a given date', async () => {
    expect(await dataDate.execute(ctx({ op: 'add', amount: 2, unit: 'days', format: 'iso' }))).toEqual({ kind: 'next', port: 'out', output: { iso: '2026-12-04T06:00:00.000Z', formatted: '2026-12-04T06:00:00.000Z', epoch: 1796364000 } })
    const sub: any = await dataDate.execute(ctx({ base: '2026-12-25T10:00', op: 'subtract', amount: 90, unit: 'minutes' }))
    expect(sub.output.iso).toBe('2026-12-25T03:00:00.000Z')
    const hrs: any = await dataDate.execute(ctx({ op: 'add', amount: 3, unit: 'hours' }))
    expect(hrs.output.iso).toBe('2026-12-02T09:00:00.000Z')
  })

  it('formats, and keeps the result under a name', async () => {
    const r: any = await dataDate.execute(ctx({ op: 'format', format: 'date_ist', name: 'when' }))
    expect(r.vars).toEqual({ when: r.output.formatted })
    expect(r.output.formatted).toMatch(/2 Dec 2026/)
    expect(((await dataDate.execute(ctx({ op: 'format', format: 'epoch', name: 'bad name' }))) as any).vars).toBeUndefined()
  })

  it('takes the error exit for an unreadable date or amount', async () => {
    expect(await dataDate.execute(ctx({ base: 'someday', op: 'add' }))).toMatchObject({ port: 'error', output: { error: 'invalid_date' } })
    expect(await dataDate.execute(ctx({ op: 'add', amount: 'x', unit: 'days' }))).toMatchObject({ port: 'error', output: { error: 'invalid_amount' } })
    expect(await dataDate.execute(ctx({ op: 'add', amount: 1, unit: 'weeks' }))).toMatchObject({ port: 'error', output: { error: 'invalid_amount' } })
  })
})

describe('list.add', () => {
  it('moves the recipient onto the list and records it', async () => {
    h.getList.mockResolvedValue({ id: 'l1', program: 'showcase-offer' })
    expect(await listAdd.execute(ctx({ listId: 'l1' }))).toEqual({ kind: 'next', port: 'ok', output: { ok: true, listId: 'l1', from: 'l0' } })
    expect(h.query).toHaveBeenCalledWith(expect.stringContaining('SET list_id = $2'), ['c1', 'l1'])
    expect(h.record).toHaveBeenCalledWith('c1', 'lead_updated', expect.objectContaining({ actor: 'workflow:w1', data: expect.objectContaining({ listId: 'l1' }) }))
  })

  it('moves the recipient onto a list of another program as-is', async () => {
    h.getList.mockResolvedValueOnce({ id: 'l2', program: 'store' })
    expect(await listAdd.execute(ctx({ listId: 'l2' }))).toEqual({ kind: 'next', port: 'ok', output: { ok: true, listId: 'l2', from: 'l0' } })
    expect(h.query).toHaveBeenCalledWith(expect.stringContaining('SET list_id = $2'), ['c1', 'l2'])
  })

  it('refuses a missing list or a database error', async () => {
    h.getList.mockResolvedValueOnce(null)
    expect(await listAdd.execute(ctx({ listId: 'nope' }))).toMatchObject({ port: 'error', output: { error: 'list_not_found' } })
    expect(await listAdd.execute(ctx({ listId: '' }))).toMatchObject({ port: 'error', output: { error: 'list_not_found' } })
    expect(h.query).not.toHaveBeenCalled()
    h.getList.mockResolvedValueOnce({ id: 'l1', program: 'showcase-offer' })
    h.query.mockRejectedValueOnce(new Error('db down'))
    expect(await listAdd.execute(ctx({ listId: 'l1' }))).toMatchObject({ port: 'error', output: { error: 'db down' } })
  })
})

describe('contact.tag and contact.note', () => {
  const saved = () => JSON.parse(h.query.mock.calls[0][1][1])

  it('adds tags without repeating one, keeping the existing, up to 20', async () => {
    const r: any = await contactTag.execute(ctx({ tags: ['vip', ' hot ', 'vip'], mode: 'add' }, { extra: { tags: ['old', 'vip'], city: 'x' } }))
    expect(r).toEqual({ kind: 'next', port: 'ok', output: { ok: true, tags: ['old', 'vip', 'hot'] } })
    expect(h.query).toHaveBeenCalledWith(expect.stringContaining("'{tags}'"), ['c1', expect.any(String)])
    expect(saved()).toEqual(['old', 'vip', 'hot'])
    h.query.mockClear()
    const many = Array.from({ length: 20 }, (_, i) => `t${i}`)
    await contactTag.execute(ctx({ tags: ['new'] }, { extra: { tags: many } }))
    expect(saved()).toHaveLength(20)
  })

  it('removes tags', async () => {
    await contactTag.execute(ctx({ tags: ['vip'], mode: 'remove' }, { extra: { tags: ['old', 'vip'] } }))
    expect(saved()).toEqual(['old'])
  })

  it('needs tags; reports a database error', async () => {
    expect(await contactTag.execute(ctx({ tags: [' ', ''] }))).toMatchObject({ port: 'error', output: { error: 'no_tags' } })
    h.query.mockRejectedValueOnce(new Error('db down'))
    expect(await contactTag.execute(ctx({ tags: ['a'] }))).toMatchObject({ port: 'error', output: { error: 'db down' } })
  })

  it('appends a dated note to the same list the agents use, keeping the last 20', async () => {
    const old = Array.from({ length: 20 }, (_, i) => ({ at: 'x', text: `n${i}` }))
    expect(await contactNote.execute(ctx({ text: ' call back at 5 ' }, { extra: { notes: old } }))).toEqual({ kind: 'next', port: 'ok', output: { ok: true } })
    expect(h.query).toHaveBeenCalledWith(expect.stringContaining("'{notes}'"), ['c1', expect.any(String)])
    const notes = saved()
    expect(notes).toHaveLength(20)
    expect(notes[19]).toEqual({ at: '2026-12-02T06:00:00.000Z', text: 'call back at 5' })
    expect(notes[0].text).toBe('n1')
    expect(await contactNote.execute(ctx({ text: '  ' }))).toMatchObject({ port: 'error', output: { error: 'empty_note' } })
  })
})

describe('store.order', () => {
  it('reads the order’s status for the contact’s phone', async () => {
    h.loadOrder.mockResolvedValueOnce({ ref: { number: 'JS-1', status: 'shipped', paymentStatus: 'paid' } })
    expect(await storeOrder.execute(ctx({ order: '#JS-1' }))).toEqual({ kind: 'next', port: 'found', output: { found: true, number: 'JS-1', status: 'shipped', paymentStatus: 'paid' } })
    expect(h.loadOrder).toHaveBeenCalledWith('JS-1', '+919876543210')
  })

  it('exits not_found for no number, an order of someone else, or a store error', async () => {
    expect(await storeOrder.execute(ctx({ order: '' }))).toMatchObject({ port: 'not_found', output: { error: 'no_order' } })
    h.loadOrder.mockResolvedValueOnce(null)
    expect(await storeOrder.execute(ctx({ order: 'JS-9' }))).toEqual({ kind: 'next', port: 'not_found', output: { found: false } })
    h.loadOrder.mockRejectedValueOnce(new Error('store down'))
    expect(await storeOrder.execute(ctx({ order: 'JS-9' }))).toMatchObject({ port: 'not_found', output: { error: 'store down' } })
  })
})
