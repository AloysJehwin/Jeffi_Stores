// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { detectRequirements, type TemplateFile } from '@controller/lib/outreach/workflows/templates'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import { workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'

// Every file in templates/ (found by glob, so new ones are covered): its id is the file name, its requirements are what
// its graph references, it publishes clean, reads only inputs its trigger declares, and holds no literal contact data.

const DIR = path.resolve(__dirname, '../../../../src/lib/outreach/workflows/templates')
const FILES = readdirSync(DIR)
  .filter(f => f.endsWith('.json'))
  .sort()
  .map(f => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(path.join(DIR, f), 'utf8')) as TemplateFile] as const)

const TEMPLATE = /\{\{[\s\S]*?\}\}/g
const USED = /(?<![\w.$])\$?input\.([A-Za-z_]\w*)|(?<![\w.$])\$?trigger\.data\.([A-Za-z_]\w*)/g

/** Every string in the graph, `example` values aside (they are test-form placeholders). */
function strings(v: unknown, key = '', out: string[] = []): string[] {
  if (typeof v === 'string') {
    if (key !== 'example') out.push(v)
  } else if (Array.isArray(v)) for (const x of v) strings(x, key, out)
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, k, out)
  return out
}

describe('workflow template catalog', () => {
  it('finds the templates', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(14)
  })

  it.each(FILES)('%s: id equals the file name and the file is a jeffi-workflow export', (id, f) => {
    expect(f.format).toBe('jeffi-workflow')
    expect(f.v).toBe(1)
    expect(f.template.id).toBe(id)
    expect(f.template.name).toBe(f.workflow.name)
    expect(f.template.description.length).toBeGreaterThan(10)
    expect(f.workflow.description).toBe(f.template.description)
  })

  it.each(FILES)('%s: the trigger and requirements match the graph', (_id, f) => {
    const graph = f.workflow.graph
    const trigger = graph.nodes.find(n => nodeSpec(n.type)?.trigger)
    expect(trigger?.type).toBe(f.template.trigger)
    const found = detectRequirements(graph)
    expect(f.template.requirements).toEqual(found)
    const by = (kind: string) => found.filter(r => r.kind === kind).map(r => r.name).sort()
    expect(f.requires.agents).toEqual(by('agent'))
    expect(f.requires.lists).toEqual(by('list'))
    expect(f.requires.workflows).toEqual(by('workflow'))
    expect(f.requires.secrets).toEqual(by('secret'))
    expect(f.requires.templates).toEqual([...by('whatsapp_template'), ...by('sms_template')].sort())
  })

  it.each(FILES)('%s: validates with no errors', (_id, f) => {
    expect(validateGraph(f.workflow.graph).errors).toEqual([])
  })

  it.each(FILES)('%s: every input it reads is declared on the trigger', (_id, f) => {
    const declared = new Set(workflowInputs(f.workflow.graph).map(i => i.name))
    const used = new Set<string>()
    for (const n of f.workflow.graph.nodes) {
      if (nodeSpec(n.type)?.trigger) continue
      for (const s of strings(n.config)) for (const t of s.matchAll(TEMPLATE)) for (const m of t[0].matchAll(USED)) used.add(m[1] ?? m[2])
    }
    expect([...used].filter(u => !declared.has(u))).toEqual([])
  })

  it.each(FILES)('%s: an expression reads the scope through $input, $trigger…', (_id, f) => {
    // Inside {{= }} a bare input.x is a path on nothing: it evaluates to undefined.
    const bare = strings(f.workflow.graph.nodes).flatMap(s => [...s.matchAll(/\{\{=([\s\S]*?)\}\}/g)].map(m => m[1]))
    expect(bare.filter(e => /(?<![\w.$'"])(input|trigger|vars|nodes|contact|run|json|env|recipient)\./.test(e))).toEqual([])
  })

  it.each(FILES)('%s: no literal phone, email or URL outside {{ }}', (_id, f) => {
    // A *.invalid host (RFC 2606) is a placeholder the workflow refuses to call until it is replaced.
    const literal = strings(f.workflow.graph.nodes).map(s => s.replace(TEMPLATE, '').replace(/https:\/\/[\w.-]+\.invalid\S*/g, ''))
    for (const s of literal) {
      expect(s).not.toMatch(/https?:\/\//i)
      expect(s).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/)
      expect(s).not.toMatch(/\+?\d[\d\s-]{8,}\d/)
    }
  })
})
