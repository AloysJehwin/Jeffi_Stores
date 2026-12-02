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

import { NODE_EXECUTORS } from '@controller/lib/outreach/workflows/nodes'
import { NODE_MANIFEST } from '@controller/lib/outreach/workflows/node-manifest'

describe('NODE_EXECUTORS', () => {
  it('has exactly one executor per NODE_MANIFEST type', () => {
    expect(Object.keys(NODE_EXECUTORS).sort()).toEqual(Object.keys(NODE_MANIFEST).sort())
  })

  it('every node that can wait can also be resumed', () => {
    for (const [type, spec] of Object.entries(NODE_MANIFEST)) {
      if (!spec.waits || type === 'delay') continue
      expect(typeof NODE_EXECUTORS[type].resume, `${type} waits but cannot resume`).toBe('function')
    }
  })

  it('every executor can execute', () => {
    for (const [type, ex] of Object.entries(NODE_EXECUTORS)) expect(typeof ex.execute, type).toBe('function')
  })
})
