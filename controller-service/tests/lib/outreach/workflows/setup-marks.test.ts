import { describe, it, expect, vi } from 'vitest'
import { NEEDS_SETUP, settleSetupMarks, stillNeedsSetup } from '@controller/lib/outreach/workflows/setup-marks'
import type { WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const pos = { x: 0, y: 0 }
const node = (id: string, type: string, config: Record<string, unknown>, label?: string): WorkflowNode => ({ id, type, config, position: pos, ...(label ? { label } : {}) })
const graph = (...nodes: WorkflowNode[]): WorkflowGraph => ({ nodes, edges: [] })
const none = () => new Set<string>()

describe('setup marks', () => {
  it('a step whose left agent is picked loses the mark; one still without keeps it', () => {
    const g = settleSetupMarks(graph(node('a', 'ai.agent', { skillId: 'agent-1' }, `Answer${NEEDS_SETUP}`), node('b', 'ai.agent', { skillId: '' }, `Other${NEEDS_SETUP}`)), none)
    expect(g.nodes.map(n => n.label)).toEqual(['Answer', `Other${NEEDS_SETUP}`])
  })

  it('a secret keeps the mark until it is set', () => {
    const http = node('h', 'http.request', { url: 'https://x.test', headers: '{"authorization": "Bearer {{secrets.CRM_TOKEN}}"}' }, `Call the CRM${NEEDS_SETUP}`)
    expect(stillNeedsSetup(http, none())).toBe(true)
    expect(settleSetupMarks(graph(http), () => new Set(['CRM_TOKEN'])).nodes[0].label).toBe('Call the CRM')
  })

  it('an empty workflow that is not required holds no mark, and a name that was only the type goes', () => {
    const call = node('call', 'phone_call', { operation: 'place', to: '{{input.phone}}', callbackWorkflowId: '' }, `phone_call${NEEDS_SETUP}`)
    const out = settleSetupMarks(graph(call), none).nodes[0]
    expect(out).not.toHaveProperty('label')
    expect(out.config).toEqual(call.config)
  })

  it('reads the secrets only when a step carries the mark', () => {
    const secrets = vi.fn(none)
    const g = graph(node('a', 'ai.agent', { skillId: '' }, 'Answer'))
    expect(settleSetupMarks(g, secrets)).toBe(g)
    expect(secrets).not.toHaveBeenCalled()
  })
})
