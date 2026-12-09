import { describe, it, expect } from 'vitest'
import { getWorkflowTemplate, WORKFLOW_TEMPLATES } from '@controller/lib/outreach/workflows/templates'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import { graphAgentIds, triggerNode } from '@controller/lib/outreach/workflows/graph'
import { isOwnerEvent, OWNER_TRIGGER_EVENTS, STORE_TRIGGER_EVENTS } from '@controller/lib/outreach/workflows/node-manifest'
import { eventInputs, isOwnerEventName } from '@controller/lib/outreach/workflows/trigger-inputs'
import { coerceRow, workflowInputs } from '@controller/lib/outreach/workflows/inputs'

const OWNER_TEMPLATES = [
  { key: 'owner-trial-ending', name: 'Trial ending → convert', event: 'trial.ending', days: 3, agent: 'owner-trial-conversion', id: 'id-trial' },
  { key: 'owner-wallet-low', name: 'Wallet low → top up', event: 'wallet.low', days: undefined, agent: 'owner-wallet-topup', id: 'id-wallet' },
  { key: 'owner-kyb-rejected', name: 'KYB rejected → fix documents', event: 'kyb.rejected', days: undefined, agent: 'owner-kyb-followup', id: 'id-kyb' },
  { key: 'owner-setup-stalled', name: 'Setup stalled → coach', event: 'setup.stalled', days: 3, agent: 'owner-onboarding-coach', id: 'id-coach' },
  { key: 'owner-whatsapp-unlinked', name: 'WhatsApp not linked → help', event: 'whatsapp.unlinked', days: 3, agent: 'owner-whatsapp-link-helper', id: 'id-wa' },
] as const

const AGENTS = Object.fromEntries(OWNER_TEMPLATES.map(t => [t.agent, t.id]))

describe('owner workflow templates', () => {
  it('ships the five, started by a platform event', () => {
    const owner = WORKFLOW_TEMPLATES.filter(t => t.key.startsWith('owner-'))
    expect(owner.map(t => t.key)).toEqual(OWNER_TEMPLATES.map(t => t.key))
    expect(owner.map(t => t.name)).toEqual(OWNER_TEMPLATES.map(t => t.name))
    for (const t of owner) expect(t.trigger).toBe('trigger.event')
  })

  it.each(OWNER_TEMPLATES.map(t => [t.key, t] as const))('%s validates with its agent and starts on its platform event', (_key, o) => {
    const t = getWorkflowTemplate(o.key)!
    const graph = t.build({ showcaseAgentId: '', agents: AGENTS })
    const v = validateGraph(graph)
    expect(v.errors).toEqual([])
    const trigger = triggerNode(graph)!
    expect(trigger.type).toBe('trigger.event')
    expect(trigger.config.event).toBe(o.event)
    expect(isOwnerEvent(trigger.config.event)).toBe(true)
    expect(trigger.config.days).toBe(o.days)
    expect(graphAgentIds(graph)).toEqual([o.id])
  })

  it.each(OWNER_TEMPLATES.map(t => [t.key, t] as const))('%s builds without its agent and then only asks for one', (_key, o) => {
    const t = getWorkflowTemplate(o.key)!
    for (const ids of [{ showcaseAgentId: '' }, { showcaseAgentId: '', agents: {} }]) {
      const graph = t.build(ids)
      const v = validateGraph(graph)
      expect(v.errors.length).toBeGreaterThan(0)
      expect(new Set(v.errors.map(e => e.field))).toEqual(new Set(['skillId']))
      expect(graph.nodes.filter(n => n.type === 'agent_handover').every(n => n.config.skillId === '')).toBe(true)
    }
  })

  it.each(OWNER_TEMPLATES.map(t => [t.key, t] as const))('%s: agent, a wait inside calling hours, a second try, and the team told on a hand-off or silence', (_key, o) => {
    const g = getWorkflowTemplate(o.key)!.build({ showcaseAgentId: '', agents: AGENTS })
    const agents = g.nodes.filter(n => n.type === 'agent_handover')
    expect(agents).toHaveLength(2)
    expect(g.nodes.find(n => n.type === 'flow.wait')?.config).toMatchObject({ callingHoursOnly: true })
    const staff = g.nodes.filter(n => n.type === 'team' && n.config.operation === 'notify_staff')
    expect(staff).toHaveLength(2)
    const edge = (from: string, port: string) => g.edges.find(e => e.from === from && e.fromPort === port)?.to
    const [first, second] = agents.map(n => n.id)
    expect(g.nodes.find(n => n.id === edge(first, 'handed_off'))?.config.operation).toBe('notify_staff')
    expect(g.nodes.find(n => n.id === edge(second, 'handed_off'))?.config.operation).toBe('notify_staff')
    expect(g.nodes.find(n => n.id === edge(first, 'failed'))?.type).toBe('flow.wait')
    expect(g.nodes.find(n => n.id === edge(second, 'failed'))?.config.operation).toBe('notify_staff')
    expect(g.nodes.find(n => n.id === edge(first, 'done'))?.type).toBe('end')
    // the notes name the owner and store from the event's plain input fields
    for (const n of staff) {
      expect(String(n.config.message)).toContain('{{input.store_name}}')
      expect(String(n.config.message)).toContain('{{input.owner_name}}')
    }
    expect(JSON.stringify(g)).not.toMatch(/trigger\.data|contact\./)
    // an event trigger has a fixed schema: nothing declared, no \`to\`, and any WhatsApp node sends as the platform
    expect(triggerNode(g)!.config.inputs).toBeUndefined()
    for (const n of g.nodes.filter(n => n.type === 'whatsapp' || n.type.startsWith('whatsapp.'))) expect(n.config).toMatchObject({ from: 'platform' })
    for (const n of g.nodes) expect(n.config.to ?? '').toBe('')
  })

  it('builds a fresh graph each time', () => {
    const t = getWorkflowTemplate('owner-wallet-low')!
    expect(t.build({ showcaseAgentId: '', agents: AGENTS })).not.toBe(t.build({ showcaseAgentId: '', agents: AGENTS }))
  })
})

describe('owner trigger events', () => {
  it('are the seven platform events, kept apart from the store events', () => {
    expect(OWNER_TRIGGER_EVENTS.map(e => e.value)).toEqual(['trial.ending', 'wallet.low', 'kyb.pending', 'kyb.rejected', 'setup.stalled', 'store.inactive', 'whatsapp.unlinked'])
    const store = new Set(STORE_TRIGGER_EVENTS.map(e => e.value as string))
    for (const e of OWNER_TRIGGER_EVENTS) expect(store.has(e.value)).toBe(false)
    expect(STORE_TRIGGER_EVENTS.map(e => e.value)).toEqual(['order.delivered', 'order.placed_cod', 'checkout.abandoned', 'payment.failed', 'review.missing'])
  })

  it('validate on a trigger node (the select takes both sets) and refuse an unknown event', () => {
    const ok = validateGraph({ nodes: [{ id: 's', type: 'trigger.event', config: { event: 'wallet.low' }, position: { x: 0, y: 0 } }], edges: [] })
    expect(ok.errors.map(e => e.message).join(' ')).not.toMatch(/unknown value/)
    const bad = validateGraph({ nodes: [{ id: 's', type: 'trigger.event', config: { event: 'nope' }, position: { x: 0, y: 0 } }], edges: [] })
    expect(bad.errors.map(e => e.message).join(' ')).toMatch(/unknown value/)
  })

  it('an owner test row is plain fields: a phone and optional text, no store or owner picker', () => {
    expect(isOwnerEventName('trial.ending')).toBe(true)
    expect(isOwnerEventName('order.delivered')).toBe(false)
    const inputs = eventInputs('kyb.rejected')
    expect(inputs.filter(i => i.required).map(i => i.name)).toEqual(['phone'])
    expect(inputs.map(i => i.name)).toEqual(expect.arrayContaining(['phone', 'owner_name', 'store_name', 'store_slug', 'tenant_id']))
    expect(inputs.map(i => i.name)).not.toEqual(expect.arrayContaining(['tenant', 'owner']))
    // a graph on that trigger takes the same schema, and a typed row passes with no tenant in it
    const g = getWorkflowTemplate('owner-kyb-rejected')!.build({ showcaseAgentId: '', agents: AGENTS })
    expect(workflowInputs(g).map(i => i.name)).toEqual(inputs.map(i => i.name))
    const { data, problems } = coerceRow(inputs, { phone: '9000000012', owner_name: 'Ramesh', store_name: 'Sri Ganesh Sweets' })
    expect(problems).toEqual([])
    expect(data).toMatchObject({ phone: '+919000000012', store_name: 'Sri Ganesh Sweets' })
    expect(data).not.toHaveProperty('tenant_id')
  })

  it('a store event row has a phone and a name, nothing about stores or owners', () => {
    const inputs = eventInputs('order.delivered')
    expect(inputs.filter(i => i.required).map(i => i.name)).toEqual(['phone'])
    expect(inputs.map(i => i.name)).toEqual(['phone', 'name', 'order', 'checkout', 'product', 'customer'])
  })
})
