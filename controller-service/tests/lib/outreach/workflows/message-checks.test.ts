// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))

import { messageIssues, type TemplateSlots } from '@controller/lib/outreach/workflows/message-checks'
import { slotsOf } from '@controller/lib/outreach/workflows/template-slots'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import type { TemplateFile } from '@controller/lib/outreach/workflows/templates'
import type { WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

// The bodies of the templates the shipped workflows use, as messaging-service/seed/catalog.ts has them.
const WA: Record<string, string> = {
  'demo/booked': 'Hi {{1}}, your demo is booked for {{2}}. Join with this link: {{3}}\n— from {{brand_name}} team',
  'demo/feedback': 'Hi {{1}}, thanks for joining the demo.\n— from {{brand_name}} team',
  'demo/reminder': 'Hi {{1}}, a reminder that your demo starts {{2}}. Join with this link: {{3}}\n— from {{brand_name}} team',
  'feedback/nps_request': 'Hi {{1}}, we would like to ask you one short question.\n— from {{brand_name}} team',
  'invoice/due_reminder': 'Hi {{1}}, invoice {{2}} for {{3}} is due on {{4}}. You can pay here: {{5}}\n— from {{brand_name}} team',
  'invoice/overdue': 'Hi {{1}}, invoice {{2}} for {{3}} was due on {{4}} and is still unpaid. You can pay here: {{5}}\n— from {{brand_name}} team',
  'lead/followup_requested': 'Hi {{1}}, you asked us to get back to you later about {{2}}.\n— from {{brand_name}} team',
  'lead/welcome': 'Hi {{1}}, thanks for getting in touch.\n— from {{brand_name}} team',
  'ops/incident_alert': 'Incident alert for {{1}}, severity {{2}}: {{3}}.\n— from {{brand_name}} team',
  'ops/incident_escalated': 'Escalation for {{1}}: the {{2}} incident was not acknowledged by on-call. {{3}}\n— from {{brand_name}} team',
  'order/cod_confirm': 'Hi {{1}}, we received your cash on delivery order {{2}}.\n— from {{brand_name}} team',
  'order/payment-failed': 'Payment for your order {{1}} did not go through.\n— from {{brand_name}} team',
  'owner/kyb_pending': 'Hi {{1}}, the business verification for {{2}} is still pending.\n— from {{brand_name}} team',
  'owner/setup_tip': 'Hi {{1}}, a quick checklist for {{2}}.\n— from {{brand_name}} team',
  'owner/welcome': 'Hi {{1}}, welcome aboard. Your store {{2}} is set up.\n— from {{brand_name}} team',
}
const SMS: Record<string, string> = {
  'cart/abandoned': '{{store_name}}: You left items in your cart. Complete your order: {{short_url}}',
  'order/payment-failed': '{{store_name}}: Payment for order {{order_number}} failed. Retry: {{short_url}}',
}
const SLOTS: TemplateSlots = {
  whatsapp: Object.fromEntries(Object.entries(WA).map(([k, b]) => [k, slotsOf('whatsapp', b, null)])),
  sms: Object.fromEntries(Object.entries(SMS).map(([k, b]) => [k, slotsOf('sms', b, null)])),
}

const DIR = path.resolve(__dirname, '../../../../src/lib/outreach/workflows/templates')
const FILES = readdirSync(DIR)
  .filter(f => f.endsWith('.json'))
  .sort()
  .map(f => [f.replace(/\.json$/, ''), (JSON.parse(readFileSync(path.join(DIR, f), 'utf8')) as TemplateFile).workflow.graph] as const)

const node = (id: string, type: string, config: Record<string, unknown> = {}): WorkflowNode => ({ id, type, config, position: { x: 0, y: 0 } })
const graph = (trigger: WorkflowNode, step: WorkflowNode): WorkflowGraph => ({ nodes: [trigger, step], edges: [{ id: 'e', from: trigger.id, fromPort: 'out', to: step.id }] })
const manual = node('t', 'trigger.manual')
const storeEvent = node('t', 'trigger.event', { event: 'order.placed_cod' })

describe('slotsOf', () => {
  it('takes a WhatsApp body’s own {{n}} (brand name aside), its header media and its link button', () => {
    expect(slotsOf('whatsapp', WA['demo/booked'], null)).toEqual(['1', '2', '3'])
    const blocks = { types: { 'twilio/media': { media: ['https://img.example/{{1}}'] } }, buttons: [{ type: 'url', title: 'Pay', value: 'https://pay.example/{{1}}' }] }
    expect(slotsOf('whatsapp', 'Pay {{1}}\n— from {{brand_name}} team', blocks as never)).toEqual(['1', 'header', 'button'])
  })

  it('takes an SMS body’s named values, not the ones messaging-service fills', () => {
    expect(slotsOf('sms', SMS['order/payment-failed'], null)).toEqual(['order_number', 'short_url'])
  })
})

describe('shipped workflow templates', () => {
  it.each(FILES)('%s: every template step points at a known template and fills all of it', (_id, g) => {
    expect(messageIssues(g, SLOTS)).toEqual({ errors: [], warnings: [] })
    expect(validateGraph(g, { templates: SLOTS }).errors).toEqual([])
  })
})

describe('messageIssues', () => {
  it('flags a WhatsApp template step left half filled, naming the values', () => {
    const g = graph(manual, node('s', 'whatsapp', { operation: 'send_template', template: 'demo/booked', params: { '1': '{{input.name}}', '2': ' ' } }))
    expect(messageIssues(g, SLOTS).errors).toEqual([{ nodeId: 's', field: 'params', message: 'Fill the template’s {{2}}, {{3}}' }])
    expect(validateGraph(g, { templates: SLOTS }).ok).toBe(false)
  })

  it('flags an SMS step that leaves a named value blank', () => {
    const g = graph(manual, node('s', 'sms', { operation: 'send', template: 'order/payment-failed', variables: { order_number: '{{input.order}}' } }))
    expect(messageIssues(g, SLOTS).errors).toEqual([{ nodeId: 's', field: 'variables', message: 'Fill the template’s {{short_url}}' }])
  })

  it('only warns about a template the library does not hold', () => {
    const g = graph(manual, node('s', 'whatsapp', { operation: 'send_template', template: 'nope/missing' }))
    expect(messageIssues(g, SLOTS)).toEqual({ errors: [], warnings: [{ nodeId: 's', field: 'template', message: 'nope/missing is not in the template library, so it may not send' }] })
  })

  it('skips the value check until the template values are known', () => {
    const g = graph(manual, node('s', 'whatsapp', { operation: 'send_template', template: 'demo/booked' }))
    expect(messageIssues(g).errors).toEqual([])
    expect(messageIssues(g, { whatsapp: {}, sms: {} }).errors).toEqual([])
  })

  it('a store event reaches a store customer: only the store’s own messages, which the store fills', () => {
    const own = graph(storeEvent, node('s', 'whatsapp', { operation: 'send_template', template: 'order/cod_confirm' }))
    expect(messageIssues(own, SLOTS).errors).toEqual([])
    const other = graph(storeEvent, node('s', 'whatsapp', { operation: 'send_template', template: 'lead/welcome', params: { '1': 'x' } }))
    expect(messageIssues(other, SLOTS).errors.map(e => e.field)).toEqual(['template'])
    const smsOnlyOnWa = graph(storeEvent, node('s', 'sms', { operation: 'send', template: 'order/cod_confirm' }))
    expect(messageIssues(smsOnlyOnWa, SLOTS).errors.map(e => e.field)).toEqual(['template'])
  })

  it('a store event step sent to another number is checked like any other', () => {
    const g = graph(storeEvent, node('s', 'whatsapp', { operation: 'send_template', template: 'ops/incident_alert', to: '+919800000000', params: { '1': 'a', '2': 'b', '3': 'c' } }))
    expect(messageIssues(g, SLOTS).errors).toEqual([])
  })

  it('leaves disabled steps, other operations and expression slugs alone', () => {
    expect(messageIssues(graph(manual, { ...node('s', 'whatsapp', { operation: 'send_template', template: 'demo/booked' }), disabled: true }), SLOTS).errors).toEqual([])
    expect(messageIssues(graph(manual, node('s', 'whatsapp', { operation: 'send_message', template: 'demo/booked' })), SLOTS).errors).toEqual([])
    expect(messageIssues(graph(manual, node('s', 'whatsapp', { operation: 'send_template', template: '{{input.template}}' })), SLOTS)).toEqual({ errors: [], warnings: [] })
  })
})
