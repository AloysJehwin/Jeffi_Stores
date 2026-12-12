// A test ItemsContext: parameters are plain values (no '=' expressions), helpers are stubs a test can override.

import { vi } from 'vitest'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { rawParam } from '@controller/lib/outreach/workflows/items/params'
import type { Item, ItemsContext } from '@controller/lib/outreach/workflows/items/types'
import type { WorkflowNode, WorkflowRunRow } from '@controller/lib/outreach/workflows/types'

export const items = (...json: Record<string, unknown>[]): Item[] => json.map((j, i) => ({ json: j, pairedItem: { item: i } }))

export function fakeCtx(type: string, config: Record<string, unknown>, inputs: Item[][] | Item[], over: Partial<ItemsContext> = {}): ItemsContext {
  const node: WorkflowNode = { id: 'n1', type, label: 'Node', config, position: { x: 0, y: 0 } }
  const spec = nodeSpec(type)
  const slots = Array.isArray(inputs[0]) || inputs.length === 0 ? (inputs as Item[][]) : [inputs as Item[]]
  let state: unknown
  const store: Record<string, Record<string, unknown>> = { global: {}, node: {} }
  const ctx: ItemsContext = {
    run: { id: '00000000-0000-0000-0000-000000000001', is_test: true } as WorkflowRunRow,
    workflow: { id: '00000000-0000-0000-0000-000000000002', name: 'Test', slug: 'test', active: false, timezone: 'Asia/Kolkata' },
    graph: { nodes: [node], edges: [] },
    node,
    inputs: slots.length ? slots : [[]],
    runIndex: 0,
    param: <T,>(name: string, _i = 0, fallback?: T) => rawParam(config, spec, name, fallback) as never,
    params: () => ({ ...config }),
    evaluate: e => e,
    rawParam: (name, fallback) => rawParam(config, spec, name, fallback),
    nodeState: { get: <T,>() => state as T | undefined, set: v => void (state = v) },
    runData: () => [],
    now: new Date('2026-12-12T10:00:00Z'),
    signal: new AbortController().signal,
    continueOnFail: false,
    errorItem: (i, e) => ({ json: { error: (e as Error)?.message || String(e) }, error: { message: (e as Error)?.message || String(e) }, pairedItem: { item: i } }),
    test: true,
    dry: false,
    helpers: {
      httpRequest: vi.fn(async () => ({ status: 200, headers: {}, body: {} })),
      secret: vi.fn(() => undefined),
      runCode: vi.fn(async () => ({ items: [], logs: [] })),
      storeBinary: vi.fn(async (bytes: Uint8Array, meta) => ({ ...meta, fileSize: bytes.length, data: Buffer.from(bytes).toString('base64') })),
      readBinary: vi.fn(async ref => new Uint8Array(Buffer.from(ref.data ?? '', 'base64'))),
      staticData: vi.fn(async (scope: 'global' | 'node') => ({ data: store[scope], save: async () => {} })),
      executeWorkflow: vi.fn(async () => []),
      respond: vi.fn(async () => {}),
      resumeUrl: () => 'https://example.test/resume/x',
      setRunMeta: vi.fn(async () => {}),
      sendEmail: vi.fn(async () => ({ id: 'm1' })),
    },
    log: vi.fn(),
    ...over,
  }
  return ctx
}
