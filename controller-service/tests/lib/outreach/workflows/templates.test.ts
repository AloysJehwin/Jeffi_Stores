import { describe, it, expect } from 'vitest'
import { getWorkflowTemplate, listWorkflowTemplates, WORKFLOW_TEMPLATES } from '@controller/lib/outreach/workflows/templates'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import { graphAgentIds, triggerNode } from '@controller/lib/outreach/workflows/graph'

const TOOLS = ['sendReviewLink', 'confirmCodOrder', 'sendWhatsAppTemplate']

describe('builtin workflow templates', () => {
  it('ships the four graphs', () => {
    expect(WORKFLOW_TEMPLATES.map(t => t.key)).toEqual(['showcase-whatsapp', 'showcase-call', 'review-after-delivery', 'cod-confirm'])
    expect(listWorkflowTemplates()).toHaveLength(4)
    expect(getWorkflowTemplate('nope')).toBeNull()
  })

  it.each(WORKFLOW_TEMPLATES.map(t => [t.key, t] as const))('%s validates once its agent is chosen', (_key, t) => {
    const graph = t.build({ showcaseAgentId: '7d2a0a58-1111-4222-8333-444455556666' })
    const v = validateGraph(graph, { toolNames: TOOLS })
    expect(v.errors).toEqual([])
    expect(triggerNode(graph)?.type).toBe(t.trigger)
  })

  it('references the showcase agent by the id passed in, never a hard-coded one', () => {
    const wa = getWorkflowTemplate('showcase-whatsapp')!.build({ showcaseAgentId: 'agent-1' })
    expect(graphAgentIds(wa)).toEqual(['agent-1'])
    const call = getWorkflowTemplate('showcase-call')!.build({ showcaseAgentId: 'agent-2' })
    expect(graphAgentIds(call)).toEqual(['agent-2'])
  })

  it('asks for an agent when the store has none', () => {
    const v = validateGraph(getWorkflowTemplate('showcase-whatsapp')!.build({ showcaseAgentId: '' }))
    expect(v.errors.map(x => x.field)).toContain('skillId')
  })

  it('store-event templates need no agent and are for shoppers', () => {
    for (const key of ['review-after-delivery', 'cod-confirm']) {
      const t = getWorkflowTemplate(key)!
      expect(t.audience).toBe('shopper')
      expect(graphAgentIds(t.build({ showcaseAgentId: '' }))).toEqual([])
    }
  })

  it('builds a fresh graph each time', () => {
    const t = getWorkflowTemplate('cod-confirm')!
    expect(t.build({ showcaseAgentId: '' })).not.toBe(t.build({ showcaseAgentId: '' }))
  })
})
