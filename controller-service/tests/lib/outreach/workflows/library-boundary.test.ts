import { describe, it, expect, vi } from 'vitest'

// The executors pull in the whole outreach stack; only the library's key sets matter here.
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

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hooksOf, NODE_HOOKS } from '@controller/lib/outreach/workflows/library/hooks'
import { DRY } from '@controller/lib/outreach/workflows/library/dry'
import { NODE_LIBRARY } from '@controller/lib/outreach/workflows/library/registry'
import { NODE_MANIFEST } from '@controller/lib/outreach/workflows/node-manifest'

// The library boundary: engine, editor shell, validation and dry runs know no node type. Per-type facts live in library/.

const ROOT = join(process.cwd(), 'controller-service/src')
const W = 'lib/outreach/workflows'
const FILES = [
  `${W}/engine/drive.ts`, `${W}/engine/execute.ts`, `${W}/engine/state.ts`, `${W}/engine/cron.ts`,
  `${W}/runs.ts`, `${W}/executions.ts`, `${W}/validate.ts`, `${W}/dry-run.ts`, `${W}/graph.ts`,
  'components/outreach/workflows/Inspector.tsx', 'components/outreach/workflows/WorkflowEditorClient.tsx',
]
// Dotted keys only: a bare key such as 'tool' is also a field kind. The cron start reads these two trigger types by design.
const KEYS = Object.keys(NODE_MANIFEST).filter(k => k.includes('.'))
const ALLOWED: Record<string, string[]> = { [`${W}/engine/cron.ts`]: ['trigger.event', 'trigger.list'] }

const quoted = (src: string): string[] => [...src.matchAll(/(['"`])([^'"`\n]*)\1/g)].map(m => m[2])

describe('library boundary', () => {
  it.each(FILES)('%s has no node-type literal', file => {
    const src = readFileSync(join(ROOT, file), 'utf8')
    const allowed = ALLOWED[file] ?? []
    const hits = [...new Set(quoted(src).filter(s => KEYS.includes(s) && !allowed.includes(s)))]
    expect(hits, `${file} names node types; move the fact to library/hooks, dry, checks or summaries`).toEqual([])
  })

  it('the check itself sees a literal', () => {
    expect(quoted(`const a = 'whatsapp.text'; const b = "end"`)).toContain('whatsapp.text')
    expect(KEYS).toContain('whatsapp.text')
  })

  it('NODE_LIBRARY has a spec, an executor and hooks for every manifest type', () => {
    for (const type of Object.keys(NODE_MANIFEST).filter(t => !NODE_MANIFEST[t].subNode)) {
      const m = NODE_LIBRARY[type]
      expect(m, `${type} is not in the library`).toBeTruthy()
      expect(m.spec, `${type} spec`).toBe(NODE_MANIFEST[type])
      expect(typeof m.executor?.execute, `${type} executor`).toBe('function')
      expect(m.hooks, `${type} hooks`).toBe(hooksOf(type))
    }
    expect(Object.keys(NODE_LIBRARY).sort()).toEqual(Object.keys(NODE_MANIFEST).filter(t => !NODE_MANIFEST[t].subNode).sort())
  })

  it('every hooks row names a real node type', () => {
    expect(Object.keys(NODE_HOOKS).filter(t => !NODE_MANIFEST[t])).toEqual([])
  })

  it('DRY describes every channel type and email', () => {
    const channels = Object.keys(NODE_MANIFEST).filter(t => NODE_MANIFEST[t].channel || hooksOf(t).sendsWithoutPhone)
    expect(channels.filter(t => !DRY[t])).toEqual([])
    expect(Object.keys(DRY).filter(t => !NODE_MANIFEST[t])).toEqual([])
  })

  it('hooks carry the facts the engine used to hard-code', () => {
    expect(hooksOf('flow.merge').join && hooksOf('flow.parallel').join).toBe(true)
    expect(['ai.agent', 'call.place', 'agent.team'].every(t => hooksOf(t).agent)).toBe(true)
    expect(hooksOf('http.request').keepSecrets).toBe(true)
    expect(hooksOf('email.send').sendsWithoutPhone).toBe(true)
    expect(hooksOf('contact.optout').testAlone).toBe(false)
    expect(hooksOf('nothing.here')).toEqual({})
  })
})
