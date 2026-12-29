import { describe, it, expect, vi } from 'vitest'

// The executors pull in the whole outreach stack; only their key set matters here.
vi.mock('@controller/lib/outreach/agent/invoke', () => ({}))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({}))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({}))
vi.mock('@controller/lib/outreach/agent/runs', () => ({}))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({}))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({}))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({}))
vi.mock('@controller/lib/outreach/agent/wa-lines', () => ({}))
vi.mock('@controller/lib/outreach/agent/guards', () => ({}))
vi.mock('@controller/lib/outreach/agent/limits', () => ({}))
vi.mock('@controller/lib/outreach/build', () => ({}))
vi.mock('@controller/lib/outreach/build/state', () => ({}))
vi.mock('@controller/lib/outreach/contacts', () => ({}))
vi.mock('@controller/lib/outreach/state', () => ({}))
vi.mock('@controller/lib/outreach/db', () => ({}))
vi.mock('@controller/lib/outreach/prompt', () => ({}))
vi.mock('@controller/lib/outreach/program-state', () => ({}))
vi.mock('@controller/lib/outreach/worker', () => ({}))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: vi.fn() }))

import { NODE_LIBRARY } from '@controller/lib/outreach/workflows/library/registry'
import { NODE_EXECUTORS } from '@controller/lib/outreach/workflows/nodes'
import { NODE_MANIFEST } from '@controller/lib/outreach/workflows/node-manifest'

// A sub-node (agent, tool) is compiled into its call, never run: it has no executor.
const STEPS = Object.keys(NODE_MANIFEST).filter(t => !NODE_MANIFEST[t].subNode).sort()

describe('NODE_EXECUTORS', () => {
  it('has exactly one executor per NODE_MANIFEST type', () => {
    expect(Object.keys(NODE_EXECUTORS).sort()).toEqual(STEPS)
  })

  it('NODE_LIBRARY joins spec, executor and hooks for every type', () => {
    expect(Object.keys(NODE_LIBRARY).sort()).toEqual(STEPS)
    for (const [type, m] of Object.entries(NODE_LIBRARY)) {
      expect(m.type).toBe(type)
      expect(m.spec).toBe(NODE_MANIFEST[type])
      expect(m.executor).toBe(NODE_EXECUTORS[type])
      expect(m.hooks, type).toBeTruthy()
    }
  })

  it('every node that can wait can also be resumed', () => {
    for (const [type, spec] of Object.entries(NODE_MANIFEST)) {
      // Items-engine nodes resume inside items/engine.ts (infra/tests/…/items), not through a legacy executor.
      if (spec.items) continue
      if (!spec.waits || type === 'delay' || type === 'flow.wait_until' || type === 'flow.business_hours' || type === 'call.callback') continue // those just hold until a time
      expect(typeof NODE_LIBRARY[type].executor.resume, `${type} waits but cannot resume`).toBe('function')
    }
  })

  it('the second wave is wired in under its manifest keys', () => {
    for (const type of ['flow.dedupe', 'flow.business_hours', 'wait.any', 'event.emit', 'data.math', 'data.random', 'data.json', 'ai.score', 'ai.decide', 'ai.answer', 'ai.moderate', 'contact.check', 'store.payment_link', 'store.review_request', 'store.track_shipment', 'store.product_search', 'store.product_link', 'store.checkout_link', 'store.cod_confirm', 'support.ticket', 'human.task']) {
      expect(NODE_LIBRARY[type]?.executor, type).toBeTruthy()
      expect(NODE_MANIFEST[type], type).toBeTruthy()
    }
    expect(typeof NODE_LIBRARY['wait.any'].executor.resume).toBe('function')
    expect(typeof NODE_LIBRARY['human.task'].executor.resume).toBe('function')
  })

  it('every executor can execute', () => {
    for (const [type, ex] of Object.entries(NODE_EXECUTORS)) expect(typeof ex.execute, type).toBe('function')
  })
})
