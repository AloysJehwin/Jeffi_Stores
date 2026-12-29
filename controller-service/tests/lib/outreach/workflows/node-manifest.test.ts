import { describe, it, expect } from 'vitest'
import { WORKFLOW_EVENT_KINDS } from '@controller/lib/outreach/workflows/types'
import { NODE_CATEGORIES, NODE_MANIFEST, nodePorts, nodeSpec, WORKFLOW_TOOL_EXCLUDE } from '@controller/lib/outreach/workflows/node-manifest'

describe('NODE_MANIFEST', () => {
  it('describes every node completely', () => {
    for (const [type, spec] of Object.entries(NODE_MANIFEST)) {
      expect(spec.label, type).toBeTruthy()
      expect(spec.description, type).toBeTruthy()
      expect(NODE_CATEGORIES, type).toContain(spec.category)
      for (const f of spec.fields) {
        expect(f.key && f.label, `${type}.${f.key}`).toBeTruthy()
        // A select that loads its options (a store's templates) has none of its own.
        if (f.kind === 'select' && !f.loadOptions) expect(f.options?.length, `${type}.${f.key} needs options`).toBeGreaterThan(0)
        if (f.kind === 'multiselect') expect(f.options?.length, `${type}.${f.key} needs options`).toBeGreaterThan(0)
        if (f.kind === 'select' && f.default !== undefined) expect(f.options!.map(o => o.value), `${type}.${f.key} default`).toContain(f.default)
      }
    }
  })

  it('has exactly the eleven triggers, and nothing else marked as one', () => {
    // schedule and message (WP2.3), workflow and error (WP2.4), call (an inbound call), calendar and gmail (polled).
    expect(Object.keys(NODE_MANIFEST).filter(t => NODE_MANIFEST[t].trigger && !NODE_MANIFEST[t].items).sort()).toEqual(['trigger.calendar', 'trigger.call', 'trigger.error', 'trigger.event', 'trigger.gmail', 'trigger.list', 'trigger.manual', 'trigger.message', 'trigger.schedule', 'trigger.webhook', 'trigger.workflow'])
    // n8n's core triggers run on the items engine only.
    expect(Object.keys(NODE_MANIFEST).filter(t => NODE_MANIFEST[t].trigger && NODE_MANIFEST[t].items).sort()).toEqual(['core.errorTrigger', 'core.executeWorkflowTrigger', 'core.formTrigger', 'core.manualTrigger', 'core.rssFeedReadTrigger', 'core.scheduleTrigger', 'core.webhook', 'core.chatTrigger'].sort())
  })

  it('channel nodes are the ones that touch the phone', () => {
    const channel = Object.keys(NODE_MANIFEST).filter(t => NODE_MANIFEST[t].channel).sort()
    expect(channel).toEqual([
      'agent.team', 'agent_handover', 'ai.agent', 'ai.respond', 'call.place', 'link.send', 'phone_call', 'showcase.publish', 'sms', 'sms.template',
      'store.checkout_link', 'store.payment_link', 'store.product_link', 'store.review_request',
      'whatsapp', 'whatsapp.ask', 'whatsapp.buttons', 'whatsapp.media', 'whatsapp.template', 'whatsapp.text',
    ])
  })

  it('the AI agent node leaves the channel to the agent’s own skill', () => {
    expect(nodeSpec('ai.agent')!.fields.map(f => f.key)).not.toContain('channel')
  })

  it('derives ports from config for switch and classify, and none for end nodes', () => {
    expect(nodePorts({ type: 'logic.switch', config: { cases: [' a ', 'b', 'a', ''] } })).toEqual(['a', 'b', 'default'])
    expect(nodePorts({ type: 'ai.classify', config: { labels: ['yes', 'no'] } })).toEqual(['yes', 'no', 'other'])
    expect(nodePorts({ type: 'end', config: {} })).toEqual([])
    expect(nodePorts({ type: 'contact.optout', config: {} })).toEqual([])
    expect(nodePorts({ type: 'nope', config: {} })).toEqual([])
  })

  it('wait.any has one exit per chosen event and always a timeout', () => {
    expect(nodePorts({ type: 'wait.any', config: { events: ['whatsapp.reply', 'call.ended'] } })).toEqual(['whatsapp.reply', 'call.ended', 'timeout'])
    expect(nodePorts({ type: 'wait.any', config: { events: ['custom', 'custom'] } })).toEqual(['custom', 'timeout'])
  })

  it('wait events include the custom event, and wait.any leaves out approvals and sub-workflows', () => {
    const waitEvents = nodeSpec('wait.event')!.fields.find(f => f.key === 'event')!.options!.map(o => o.value)
    expect(waitEvents).toContain('custom')
    const anyEvents = nodeSpec('wait.any')!.fields.find(f => f.key === 'events')!.options!.map(o => o.value)
    expect(anyEvents).toContain('custom')
    expect(anyEvents).not.toContain('approval.decided')
    expect(anyEvents).not.toContain('workflow.finished')
    expect(WORKFLOW_EVENT_KINDS).toContain('custom')
  })

  it('does not look up inherited properties as node types', () => {
    expect(nodeSpec('constructor')).toBeNull()
    expect(nodeSpec('__proto__')).toBeNull()
  })

  it('keeps call-only tools out of the tool node', () => {
    expect(WORKFLOW_TOOL_EXCLUDE).toEqual(expect.arrayContaining(['endCall', 'placeCall', 'setOutcome']))
  })
})
