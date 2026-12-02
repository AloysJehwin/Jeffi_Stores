import { describe, it, expect } from 'vitest'
import { NODE_CATEGORIES, NODE_MANIFEST, nodePorts, nodeSpec, WORKFLOW_TOOL_EXCLUDE } from '@controller/lib/outreach/workflows/node-manifest'

describe('NODE_MANIFEST', () => {
  it('describes every node completely', () => {
    for (const [type, spec] of Object.entries(NODE_MANIFEST)) {
      expect(spec.label, type).toBeTruthy()
      expect(spec.description, type).toBeTruthy()
      expect(NODE_CATEGORIES, type).toContain(spec.category)
      for (const f of spec.fields) {
        expect(f.key && f.label, `${type}.${f.key}`).toBeTruthy()
        if (f.kind === 'select') expect(f.options?.length, `${type}.${f.key} needs options`).toBeGreaterThan(0)
        if (f.kind === 'select' && f.default !== undefined) expect(f.options!.map(o => o.value), `${type}.${f.key} default`).toContain(f.default)
      }
    }
  })

  it('has exactly the four triggers, and nothing else marked as one', () => {
    expect(Object.keys(NODE_MANIFEST).filter(t => NODE_MANIFEST[t].trigger).sort()).toEqual(['trigger.event', 'trigger.list', 'trigger.manual', 'trigger.webhook'])
  })

  it('channel nodes are the ones that touch the phone', () => {
    const channel = Object.keys(NODE_MANIFEST).filter(t => NODE_MANIFEST[t].channel).sort()
    expect(channel).toEqual(['ai.agent', 'ai.respond', 'call.place', 'link.send', 'showcase.publish', 'sms.template', 'whatsapp.template', 'whatsapp.text'])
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

  it('does not look up inherited properties as node types', () => {
    expect(nodeSpec('constructor')).toBeNull()
    expect(nodeSpec('__proto__')).toBeNull()
  })

  it('keeps call-only tools out of the tool node', () => {
    expect(WORKFLOW_TOOL_EXCLUDE).toEqual(expect.arrayContaining(['endCall', 'placeCall', 'setOutcome']))
  })
})
