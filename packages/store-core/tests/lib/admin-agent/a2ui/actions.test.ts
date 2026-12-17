import { describe, it, expect } from 'vitest'
import { mapSurfaceAction } from '@/lib/admin-agent/a2ui/actions'
import { appendMessage, originOf, safeAppPath, safeLinkUrl, safeMediaUrl } from '@/lib/admin-agent/a2ui/protocol'

const model = { origin: 'model' as const }
const map = (name: string, context: Record<string, unknown>, scope: Parameters<typeof mapSurfaceAction>[1] = model) =>
  mapSurfaceAction({ name, context }, scope)

describe('mapSurfaceAction', () => {
  it('sends a button’s text as the next message, but never the resolver’s control message', () => {
    expect(map('send_message', { text: '  Draft a reminder ' })).toEqual({ type: 'send', text: 'Draft a reminder' })
    expect(map('send_message', { text: '__quotation_confirm__[]' })).toBeNull()
    expect(map('send_message', { text: 'x'.repeat(2001) })).toBeNull()
    expect(map('send_message', {})).toBeNull()
  })

  it('writes a filled form out as a message, skipping blanks', () => {
    const intent = map('submit_form', { intent: 'Create a coupon', labels: ['Code', 'Active', 'Types', 'Note'], f0: 'SAVE10', f1: false, f2: ['a', 'b'], f3: '' })
    expect(intent).toEqual({ type: 'send', text: 'Form "Create a coupon" filled in:\n- Code: SAVE10\n- Active: no\n- Types: a, b' })
    expect(map('submit_form', { labels: ['Code'], f0: '' })).toBeNull()
  })

  it('writes a checklist as its ticked and unticked items', () => {
    const context = { intent: 'Packing', kind: 'checklist', labels: ['Invoice inside', 'Fragile tape', 'Gift note'], f0: true, f1: false, f2: true }
    expect(map('submit_form', context)).toEqual({ type: 'send', text: 'Checklist "Packing" filled in:\n- Invoice inside: yes\n- Fragile tape: no\n- Gift note: yes' })
  })

  it('writes quantities as label: value unit, skipping rows left blank', () => {
    const context = { intent: 'Restock', kind: 'quantities', labels: ['Drill (SKU1)', 'Bolt', 'Nut'], units: ['pcs', '', 'pcs'], f0: 20, f1: '50', f2: '' }
    expect(map('submit_form', context)).toEqual({ type: 'send', text: 'Quantities "Restock" filled in:\n- Drill (SKU1): 20 pcs\n- Bolt: 50' })
    expect(map('submit_form', { ...context, f0: '', f1: '' })).toBeNull()
  })

  it('writes a period and its filters, and calls any other kind a form', () => {
    const period = { intent: 'Sales', kind: 'date_range', labels: ['From', 'To', 'Period', 'Channel'], f0: '2026-11-01', f1: '', f2: ['Last 7 days'], f3: ['Amazon'] }
    expect(map('submit_form', period)).toEqual({ type: 'send', text: 'Period "Sales" filled in:\n- From: 2026-11-01\n- Period: Last 7 days\n- Channel: Amazon' })
    for (const kind of ['constructor', '__proto__', 'form', 7]) {
      expect(map('submit_form', { intent: 'X', kind, labels: ['A'], f0: 'b' })).toEqual({ type: 'send', text: 'Form "X" filled in:\n- A: b' })
    }
  })

  it('takes exactly one pick from the offered ids', () => {
    const context = { kind: 'customer', ids: ['c1', 'c2'], labels: ['Priya', 'Ravi'] }
    expect(map('pick_option', { ...context, selected: ['c2'] })).toEqual({ type: 'pick', kind: 'customer', id: 'c2', label: 'Ravi' })
    expect(map('pick_option', { ...context, selected: [] })).toBeNull()
    expect(map('pick_option', { ...context, selected: ['c1', 'c2'] })).toBeNull()
    expect(map('pick_option', { ...context, selected: ['c9'] })).toBeNull()
  })

  it('decides only the change this server surface was built for', () => {
    const scope = { origin: 'server' as const, decides: 'a1' }
    expect(map('approve_action', { actionId: 'a1' }, scope)).toEqual({ type: 'decide', decision: 'approve', actionId: 'a1' })
    expect(map('reject_action', { actionId: 'a1' }, scope)).toEqual({ type: 'decide', decision: 'reject', actionId: 'a1' })
    expect(map('approve_action', { actionId: 'a2' }, scope)).toBeNull()
    expect(map('approve_action', { actionId: 'a1' }, { origin: 'server' })).toBeNull()
    expect(map('approve_action', { actionId: 'a1' }, { origin: 'model', decides: 'a1' })).toBeNull()
  })

  it('drops anything else', () => {
    expect(map('open_modal', {})).toBeNull() // a Details or gallery trigger only opens its Modal
    expect(map('call_api', { url: '/api/admin/x' })).toBeNull()
  })
})

describe('protocol helpers', () => {
  it('keeps links inside the panel or on https, and media off API routes', () => {
    expect(safeAppPath('/admin/orders?x=1')).toBe('/admin/orders?x=1')
    expect(safeAppPath('/admin/%2e%2e/api')).toBeNull()
    expect(safeAppPath('/administrator')).toBeNull()
    expect(safeLinkUrl('https://a.example')).toBe('https://a.example')
    expect(safeLinkUrl('java\nscript:alert(1)')).toBeNull()
    expect(safeMediaUrl('/uploads/a.png')).toBe('/uploads/a.png')
    expect(safeMediaUrl('/api/admin/export')).toBeNull()
    expect(safeMediaUrl('//evil.example/a.png')).toBeNull()
  })

  it('groups streamed messages by surface and treats unmarked ones as the model’s', () => {
    const create = { version: '1.0', createSurface: { surfaceId: 's1' } }
    const update = { version: '1.0', updateComponents: { surfaceId: 's1', components: [] } }
    const blocks = appendMessage(appendMessage([{ type: 'text' }], create), update)
    expect(blocks).toEqual([{ type: 'text' }, { type: 'a2ui', surfaceId: 's1', messages: [create, update] }])
    expect(appendMessage(blocks, { version: '1.0' })).toBe(blocks)
    expect(originOf([create])).toBe('model')
  })
})
