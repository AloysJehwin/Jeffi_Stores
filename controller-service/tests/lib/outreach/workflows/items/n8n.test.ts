import { describe, expect, it } from 'vitest'
import { exportN8n, importN8n, N8nImportError } from '@controller/lib/outreach/workflows/items/n8n'
import { NODE_MANIFEST } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const n8nNode = (name: string, type: string, parameters: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  id: `id-${name}`, name, type, typeVersion: 1, position: [100, 200], parameters, ...extra,
})
const link = (...targets: ([string, number?] | null)[][]) => ({ main: targets.map(t => t.filter(Boolean).map(x => ({ node: (x as [string, number?])[0], type: 'main', index: (x as [string, number?])[1] ?? 0 }))) })
const wf = (nodes: unknown[], connections: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ name: 'T', nodes, connections, settings: { executionOrder: 'v1' }, ...extra })

const byLabel = (g: WorkflowGraph, label: string): WorkflowNode => {
  const n = g.nodes.find(x => x.label === label)
  if (!n) throw new Error(`no node ${label}`)
  return n
}
/** Edges as "from label:port -> to label[:toPort]" so ids do not matter. */
const edgeKeys = (g: WorkflowGraph) => {
  const label = (id: string) => g.nodes.find(n => n.id === id)?.label ?? id
  return g.edges.map((e: WorkflowEdge) => `${label(e.from)}:${e.fromPort}->${label(e.to)}${e.toPort ? `:${e.toPort}` : ''}`).sort()
}

describe('importN8n', () => {
  it('maps Set -> If -> two branches -> Merge by input index', () => {
    const { graph, warnings } = importN8n(wf(
      [
        n8nNode('Start', 'n8n-nodes-base.manualTrigger'),
        n8nNode('Set', 'n8n-nodes-base.set', { mode: 'manual', assignments: { assignments: [] } }, { typeVersion: 3.4 }),
        n8nNode('If', 'n8n-nodes-base.if', { conditions: { combinator: 'and', conditions: [] } }, { typeVersion: 2.2 }),
        n8nNode('Yes', 'n8n-nodes-base.noOp'),
        n8nNode('No', 'n8n-nodes-base.noOp'),
        n8nNode('Join', 'n8n-nodes-base.merge', {}, { typeVersion: 3 }),
      ],
      {
        Start: link([['Set']]),
        Set: link([['If']]),
        If: link([['Yes']], [['No']]),
        Yes: link([['Join', 0]]),
        No: link([['Join', 1]]),
      },
    ))
    expect(graph.engine).toBe('items')
    expect(graph.nodes.map(n => n.type)).toEqual(['core.manualTrigger', 'core.set', 'core.if', 'core.noOp', 'core.noOp', 'core.merge'])
    expect(byLabel(graph, 'If').position).toEqual({ x: 100, y: 200 })
    expect(edgeKeys(graph)).toEqual(['If:false->No', 'If:true->Yes', 'No:out->Join:input2', 'Set:out->If', 'Start:out->Set', 'Yes:out->Join:input1'].sort())
    expect(warnings).toEqual([])
  })

  it('maps Switch outputs and the fallback exit', () => {
    const rule = { conditions: { combinator: 'and', conditions: [] } }
    const { graph } = importN8n(wf(
      [
        n8nNode('Sw', 'n8n-nodes-base.switch', { mode: 'rules', rules: { values: [rule, rule] }, options: { fallbackOutput: 'extra' } }, { typeVersion: 3.2 }),
        n8nNode('A', 'n8n-nodes-base.noOp'), n8nNode('B', 'n8n-nodes-base.noOp'), n8nNode('Other', 'n8n-nodes-base.noOp'),
      ],
      { Sw: link([['A']], [['B']], [['Other']]) },
    ))
    expect(edgeKeys(graph)).toEqual(['Sw:0->A', 'Sw:1->B', 'Sw:fallback->Other'])
  })

  it('maps Loop Over Items done (0) and loop (1)', () => {
    const { graph } = importN8n(wf(
      [n8nNode('Loop', 'n8n-nodes-base.splitInBatches', { batchSize: 5 }, { typeVersion: 3 }), n8nNode('Done', 'n8n-nodes-base.noOp'), n8nNode('Body', 'n8n-nodes-base.noOp')],
      { Loop: link([['Done']], [['Body']]), Body: link([['Loop']]) },
    ))
    expect(edgeKeys(graph)).toEqual(['Body:out->Loop', 'Loop:done->Done', 'Loop:loop->Body'])
    expect(byLabel(graph, 'Loop').config.batchSize).toBe(5)
  })

  it('maps continueErrorOutput to the error exit and the node settings', () => {
    const { graph } = importN8n(wf(
      [
        n8nNode('Call', 'n8n-nodes-base.httpRequest', { method: 'GET', url: 'https://example.com' }, {
          onError: 'continueErrorOutput', retryOnFail: true, maxTries: 4, waitBetweenTries: 2000, alwaysOutputData: true, executeOnce: true, notes: 'hello', disabled: true,
        }),
        n8nNode('Ok', 'n8n-nodes-base.noOp'), n8nNode('Err', 'n8n-nodes-base.noOp'),
      ],
      { Call: link([['Ok']], [['Err']]) },
    ))
    expect(edgeKeys(graph)).toEqual(['Call:error->Err', 'Call:out->Ok'])
    const call = byLabel(graph, 'Call')
    expect(call.settings).toEqual({ onError: 'errorOutput', retry: { maxAttempts: 4, delaySeconds: 2, backoff: 'fixed' }, alwaysOutputData: true, executeOnce: true, notes: 'hello' })
    expect(call.disabled).toBe(true)
  })

  it('maps older onError values', () => {
    const { graph } = importN8n(wf([
      n8nNode('A', 'n8n-nodes-base.noOp', {}, { continueOnFail: true }),
      n8nNode('B', 'n8n-nodes-base.noOp', {}, { onError: 'stopWorkflow' }),
    ]))
    expect(byLabel(graph, 'A').settings?.onError).toBe('continue')
    expect(byLabel(graph, 'B').settings?.onError).toBe('stop')
  })

  it('keys pinData by node id and wraps bare items', () => {
    const { graph } = importN8n(wf(
      [n8nNode('Start', 'n8n-nodes-base.manualTrigger'), n8nNode('Set', 'n8n-nodes-base.set')],
      {},
      { pinData: { Start: [{ json: { a: 1 } }], Set: [{ b: 2 }], Gone: [{ json: {} }] } },
    ))
    expect(graph.pinData).toEqual({ [byLabel(graph, 'Start').id]: [{ json: { a: 1 } }], [byLabel(graph, 'Set').id]: [{ json: { b: 2 } }] })
  })

  it('turns sticky notes into canvas notes, not nodes', () => {
    const { graph } = importN8n(wf([
      n8nNode('Start', 'n8n-nodes-base.manualTrigger'),
      { ...n8nNode('Sticky Note', 'n8n-nodes-base.stickyNote', { content: '## Hi', width: 300, height: 120, color: 2 }), position: [10, 20] },
    ]))
    expect(graph.nodes).toHaveLength(1)
    expect(graph.notes).toHaveLength(1)
    expect(graph.notes?.[0]).toMatchObject({ text: '## Hi', position: { x: 10, y: 20 }, size: { width: 300, height: 120 } })
  })

  it('replaces an unknown node with a No Operation, warns and keeps its connections', () => {
    const { graph, warnings } = importN8n(wf(
      [n8nNode('Start', 'n8n-nodes-base.manualTrigger'), n8nNode('Slack', 'n8n-nodes-base.slack', { channel: 'x' }), n8nNode('After', 'n8n-nodes-base.noOp')],
      { Start: link([['Slack']]), Slack: link([['After']]) },
    ))
    expect(byLabel(graph, 'Slack').type).toBe('core.noOp')
    expect(byLabel(graph, 'Slack').config).toEqual({})
    expect(edgeKeys(graph)).toEqual(['Slack:out->After', 'Start:out->Slack'])
    expect(warnings.some(w => w.includes('Slack') && w.includes('n8n-nodes-base.slack'))).toBe(true)
  })

  it('warns about credentials and never copies them', () => {
    const { graph, warnings } = importN8n(wf([
      n8nNode('Call', 'n8n-nodes-base.httpRequest', { url: 'https://x.test', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth' }, { credentials: { httpHeaderAuth: { id: '1', name: 'My key' } } }),
    ]))
    const call = byLabel(graph, 'Call')
    expect(call.config.authentication).toBe('none')
    expect(JSON.stringify(graph)).not.toContain('My key')
    expect(warnings.some(w => w.includes('httpHeaderAuth') && w.includes('connection'))).toBe(true)
  })

  it('warns when the execution order is not v1', () => {
    const { warnings } = importN8n({ nodes: [n8nNode('A', 'n8n-nodes-base.noOp')], connections: {}, settings: {} })
    expect(warnings.some(w => w.includes('v1'))).toBe(true)
  })

  it('accepts a { workflow } wrapper, a bare paste and a JSON string', () => {
    const body = { nodes: [n8nNode('A', 'n8n-nodes-base.noOp')], connections: {} }
    expect(importN8n({ workflow: body }).graph.nodes).toHaveLength(1)
    expect(importN8n(body).graph.nodes).toHaveLength(1)
    expect(importN8n(JSON.stringify(body)).graph.nodes).toHaveLength(1)
  })

  it('gives clashing node ids and names unique values', () => {
    const { graph } = importN8n(wf([n8nNode('A', 'n8n-nodes-base.noOp'), n8nNode('B', 'n8n-nodes-base.noOp')]))
    expect(new Set(graph.nodes.map(n => n.id)).size).toBe(2)
  })

  it('rejects unusable input', () => {
    for (const bad of [null, 42, 'not json', [], {}, { nodes: 'x' }, { nodes: [], connections: [] }]) {
      expect(() => importN8n(bad), JSON.stringify(bad)).toThrow(N8nImportError)
    }
  })
})

describe('exportN8n', () => {
  const nonCore = Object.keys(NODE_MANIFEST).find(k => !NODE_MANIFEST[k].n8nType) as string

  const graph = (): WorkflowGraph => ({
    engine: 'items',
    nodes: [
      { id: 't', type: 'core.manualTrigger', label: 'Start', config: {}, position: { x: 0, y: 0 } },
      { id: 'i', type: 'core.if', label: 'Check', config: { conditions: { combinator: 'and', conditions: [] } }, position: { x: 200, y: 40 }, settings: { retry: { maxAttempts: 3, delaySeconds: 2, backoff: 'fixed' }, notes: 'n' } },
      { id: 'a', type: 'core.noOp', label: 'Yes', config: {}, position: { x: 400, y: 0 } },
      { id: 'b', type: 'core.noOp', label: 'No', config: {}, position: { x: 400, y: 100 }, disabled: true },
      { id: 'm', type: 'core.merge', label: 'Join', config: {}, position: { x: 600, y: 50 } },
      { id: 'h', type: 'core.httpRequest', label: 'Call', config: { method: 'GET', url: 'https://x.test' }, position: { x: 800, y: 50 }, settings: { onError: 'errorOutput', alwaysOutputData: true, executeOnce: true } },
      { id: 'e', type: 'core.noOp', label: 'Failed', config: {}, position: { x: 1000, y: 100 } },
    ],
    edges: [
      { id: '1', from: 't', fromPort: 'out', to: 'i' },
      { id: '2', from: 'i', fromPort: 'true', to: 'a' },
      { id: '3', from: 'i', fromPort: 'false', to: 'b' },
      { id: '4', from: 'a', fromPort: 'out', to: 'm', toPort: 'input1' },
      { id: '5', from: 'b', fromPort: 'out', to: 'm', toPort: 'input2' },
      { id: '6', from: 'm', fromPort: 'out', to: 'h' },
      { id: '7', from: 'h', fromPort: 'error', to: 'e' },
    ],
    notes: [{ id: 'n1', text: 'Remember', color: 'blue', position: { x: 5, y: 6 }, size: { width: 200, height: 100 } }],
    pinData: { t: [{ json: { x: 1 } }] },
  })

  it('writes n8n nodes, indexed connections, settings and pinData by name', () => {
    const { json, warnings } = exportN8n(graph(), { name: 'Flow' }) as { json: any; warnings: string[] }
    expect(warnings).toEqual([])
    expect(json.name).toBe('Flow')
    expect(json.settings.executionOrder).toBe('v1')
    const node = (name: string) => json.nodes.find((n: any) => n.name === name)
    expect(node('Check')).toMatchObject({ type: 'n8n-nodes-base.if', position: [200, 40], retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, notes: 'n' })
    expect(node('No').disabled).toBe(true)
    expect(node('Call')).toMatchObject({ onError: 'continueErrorOutput', alwaysOutputData: true, executeOnce: true })
    expect(json.connections.Check.main).toEqual([[{ node: 'Yes', type: 'main', index: 0 }], [{ node: 'No', type: 'main', index: 0 }]])
    expect(json.connections.No.main[0][0]).toEqual({ node: 'Join', type: 'main', index: 1 })
    expect(json.connections.Call.main).toEqual([[], [{ node: 'Failed', type: 'main', index: 0 }]])
    expect(json.pinData).toEqual({ Start: [{ json: { x: 1 } }] })
    expect(node('Sticky Note')).toMatchObject({ type: 'n8n-nodes-base.stickyNote', parameters: { content: 'Remember', width: 200, height: 100 } })
  })

  it('round trips through import', () => {
    const g = graph()
    const { json } = exportN8n(g, { name: 'Flow' })
    const { graph: back, warnings } = importN8n(json)
    expect(warnings).toEqual([])
    expect(back.nodes.map(n => [n.label, n.type, n.config, n.settings, n.disabled, n.position])).toEqual(g.nodes.map(n => [n.label, n.type, n.config, n.settings, n.disabled, n.position]))
    expect(edgeKeys(back)).toEqual(edgeKeys(g))
    expect(back.notes?.[0]).toMatchObject({ text: 'Remember', color: 'blue', position: { x: 5, y: 6 }, size: { width: 200, height: 100 } })
    expect(back.pinData).toEqual({ [byLabel(back, 'Start').id]: [{ json: { x: 1 } }] })
  })

  it('exports a Jeffi-only node as a No Operation with a warning, and restores it on import', () => {
    const g: WorkflowGraph = { engine: 'items', nodes: [{ id: 'x', type: nonCore, label: 'Special', config: { foo: 'bar' }, position: { x: 1, y: 2 } }], edges: [] }
    const { json, warnings } = exportN8n(g, { name: 'S' }) as { json: any; warnings: string[] }
    expect(json.nodes[0].type).toBe('n8n-nodes-base.noOp')
    expect(warnings.some(w => w.includes(nonCore))).toBe(true)
    const back = importN8n(json).graph
    expect(back.nodes[0]).toMatchObject({ type: nonCore, label: 'Special', config: { foo: 'bar' } })
  })

  it('warns about trimmed retries and drops connection ids', () => {
    const g = graph()
    g.nodes[5].config = { method: 'GET', url: 'u', authentication: 'connection', connectionId: 'abc' }
    g.nodes[1].settings = { retry: { maxAttempts: 8, delaySeconds: 30, backoff: 'exponential' }, timeoutSeconds: 10 }
    const { json, warnings } = exportN8n(g, { name: 'S' }) as { json: any; warnings: string[] }
    expect(warnings.length).toBeGreaterThanOrEqual(3)
    expect(json.nodes.find((n: any) => n.name === 'Call').parameters).toEqual({ method: 'GET', url: 'u', authentication: 'none' })
    expect(json.nodes.find((n: any) => n.name === 'Check')).toMatchObject({ maxTries: 5, waitBetweenTries: 5000 })
  })
})
