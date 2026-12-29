import { flagFields, flagValues, READY_FLAGS, type Flags } from '../flags'
import { normalizePhone } from '../phone'
import { nodeSpec } from './node-manifest'
import { outputFields } from './node-manifest/attach'
import { specNeedsContact } from './node-manifest/types'
import { eventInputs } from './trigger-inputs'
import type { WorkflowGraph, WorkflowNode } from './types'

// A workflow's inputs: declared on its trigger (config.inputs), versioned with the graph. Browser-safe (no server
// imports); the test form, executions, the webhook and the editor all read the schema from here.

export const INPUT_FIELD_TYPES = ['text', 'long_text', 'number', 'phone', 'email', 'url', 'select', 'boolean', 'date', 'json'] as const
export type InputFieldType = (typeof INPUT_FIELD_TYPES)[number]

export interface WorkflowInput {
  /** INPUT_NAME, unique in the schema: the key in the input item. */
  name: string
  /** Shown in forms; falls back to the humanised name. */
  label?: string
  type: InputFieldType
  required?: boolean
  /** At most 200 characters, shown under the field. */
  description?: string
  /** A placeholder hint only: never filled in or sent as a value. */
  example?: string
  /** Type 'select' only, 1 to 50 values. */
  options?: string[]
  default?: string | number | boolean
  /** A heading the start form puts this input under ("Needed for the call"); inputs keep their order inside it. */
  group?: string
  /** Shown boxed in the start form, for the input worth filling first. */
  highlight?: boolean
}

export const INPUT_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/

/** Triggers whose inputs the author edits. trigger.event has a fixed schema per event (eventInputs). */
export const SCHEMA_TRIGGERS = ['trigger.manual', 'trigger.webhook', 'trigger.workflow', 'trigger.list'] as const

export interface TriggerInputConfig {
  inputs?: WorkflowInput[]
  /** The phone input the run is about. */
  subject?: string
  /** Pinned test rows. */
  sample?: Record<string, unknown>[]
}

export interface FieldProblem {
  field: string
  message: string
}

const MAX_OPTIONS = 50
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Tolerant: keeps what is usable, drops bad or repeated names. The old callable types (text, number, boolean, json) are the same names here. */
export function parseInputs(raw: unknown): WorkflowInput[] {
  if (!Array.isArray(raw)) return []
  const out: WorkflowInput[] = []
  for (const x of raw) {
    if (!isRecord(x)) continue
    const name = typeof x.name === 'string' ? x.name.trim() : ''
    if (!INPUT_NAME.test(name) || out.some(i => i.name === name)) continue
    let type: InputFieldType = (INPUT_FIELD_TYPES as readonly string[]).includes(x.type as string) ? (x.type as InputFieldType) : 'text'
    let options: string[] | undefined
    if (type === 'select') {
      options = [...new Set((Array.isArray(x.options) ? x.options : []).map(o => str(o, 100)).filter(Boolean))].slice(0, MAX_OPTIONS)
      if (!options.length) {
        type = 'text'
        options = undefined
      }
    }
    const label = str(x.label, 80)
    const description = str(x.description, 200)
    const example = typeof x.example === 'number' ? String(x.example) : str(x.example, 200)
    const dflt = typeof x.default === 'string' || typeof x.default === 'number' || typeof x.default === 'boolean' ? x.default : undefined
    const group = str(x.group, 60)
    out.push({
      name,
      ...(label ? { label } : {}),
      type,
      ...(x.required === true ? { required: true } : {}),
      ...(description ? { description } : {}),
      ...(example ? { example } : {}),
      ...(options ? { options } : {}),
      ...(dflt !== undefined && dflt !== '' ? { default: dflt } : {}),
      ...(group ? { group } : {}),
      ...(x.highlight === true ? { highlight: true } : {}),
    })
  }
  return out
}

/** The inputs under their headings, in the order each heading first appears; inputs without one come first, unheaded. */
export function groupInputs(inputs: WorkflowInput[]): { group: string | null; inputs: WorkflowInput[] }[] {
  const out: { group: string | null; inputs: WorkflowInput[] }[] = []
  const loose = inputs.filter(i => !i.group)
  if (loose.length) out.push({ group: null, inputs: loose })
  for (const i of inputs) {
    if (!i.group) continue
    const at = out.find(g => g.group === i.group)
    if (at) at.inputs.push(i)
    else out.push({ group: i.group, inputs: [i] })
  }
  return out
}

const trigger = (graph: WorkflowGraph): WorkflowNode | null => graph.nodes.find(n => nodeSpec(n.type)?.trigger) ?? null

// {{input.x}}, {{trigger.data.x}}, {{contact.x}} and, in {{= ...}}, $input.x, $trigger.data.x, $contact.x.
const TEMPLATE = /\{\{=?([\s\S]*?)\}\}/g
const USED = /(?<![\w.$])\$?(?:input|contact)\.([A-Za-z_]\w*)|(?<![\w.$])\$?trigger\.data\.([A-Za-z_]\w*)/g

function usedKeys(graph: WorkflowGraph): string[] {
  const out: string[] = []
  for (const n of graph.nodes) {
    if (nodeSpec(n.type)?.trigger) continue
    const text = JSON.stringify(n.config ?? {})
    for (const t of text.matchAll(TEMPLATE)) {
      for (const m of t[1].matchAll(USED)) {
        const key = m[1] ?? m[2]
        if (INPUT_NAME.test(key) && !out.includes(key)) out.push(key)
      }
    }
  }
  return out
}

/** The inputs a graph without a declared schema probably wants: the phone when a node reaches someone, then every field its nodes read (optional text). */
export function suggestInputs(graph: WorkflowGraph): WorkflowInput[] {
  const out: WorkflowInput[] = []
  const reaches = graph.nodes.some(n => {
    const spec = nodeSpec(n.type)
    return !!spec && specNeedsContact(spec)
  })
  if (reaches) out.push({ name: 'phone', type: 'phone', required: true })
  for (const key of usedKeys(graph)) {
    if (out.some(i => i.name === key)) continue
    out.push(key === 'phone' ? { name: key, type: 'phone' } : { name: key, type: 'text' })
  }
  return out
}

/** The schema a run of this graph takes: the trigger's declared inputs, a store or platform event's fixed fields, else the suggestion. */
export function workflowInputs(graph: WorkflowGraph): WorkflowInput[] {
  const t = trigger(graph)
  if (t?.type === 'trigger.event') return eventInputs(String(t.config?.event ?? ''))
  const declared = parseInputs(t?.config?.inputs)
  return declared.length ? declared : suggestInputs(graph)
}

/** The phone input the run is about: config.subject when it names one, else the first phone input, else none. */
export function subjectInput(graph: WorkflowGraph): string | null {
  const inputs = workflowInputs(graph)
  const named = str(trigger(graph)?.config?.subject, 40)
  if (named && inputs.some(i => i.name === named && i.type === 'phone')) return named
  return inputs.find(i => i.type === 'phone')?.name ?? null
}

/** {{lead.*}} keys the editor offers (lead-facts.ts leadScope): what the person said, else the run's input. */
export const LEAD_KEYS = ['business_name', 'owner_name', 'what_they_do', 'category', 'city', 'address', 'hours', 'language'] as const

/** A run is about a lead when it has a phone subject or a lead fact among its inputs. */
export const isLeadWorkflow = (graph: WorkflowGraph): boolean =>
  !!subjectInput(graph) || workflowInputs(graph).some(i => (LEAD_KEYS as readonly string[]).includes(i.name))

/** {{lead.flags.*}} names the editor offers: the ready-made flags, then the ones this graph's Structured Outputs declare. */
export const leadFlagNames = (graph: WorkflowGraph): string[] => [
  ...new Set([...READY_FLAGS, ...graph.nodes.filter(n => n.type === 'structured_output').flatMap(n => flagFields(outputFields(n.config?.fields)))].map(f => f.name)),
]

/** The editor's stand-in for {{lead.*}}: the row's own values (a correction on the call is only known at run time). */
export function leadSample(row: Record<string, unknown>): Record<string, string | Flags> {
  const val = (k: string) => (typeof row[k] === 'string' || typeof row[k] === 'number' ? String(row[k]).trim() : '')
  return { ...Object.fromEntries(LEAD_KEYS.map(k => [k, val(k) || (k === 'what_they_do' ? val('category') : '')])), flags: flagValues(row.flags) }
}

export const humanize = (name: string): string => {
  const s = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()
  return s ? s[0].toUpperCase() + s.slice(1) : name
}

const TRUE = ['true', 'yes', '1']
const FALSE = ['false', 'no', '0']
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

const isEmpty = (v: unknown): boolean => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

/** One non-empty value as its type: the stored value, or why it does not fit. */
export function coerceValue(input: WorkflowInput, v: unknown): { value?: unknown; error?: string } {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '').trim()
  switch (input.type) {
    case 'number': {
      const n = typeof v === 'number' ? v : Number(s)
      return s !== '' && Number.isFinite(n) ? { value: n } : { error: 'must be a number' }
    }
    case 'phone': {
      const p = normalizePhone(v)
      return p ? { value: p } : { error: 'not a valid Indian mobile number' }
    }
    case 'email':
      return EMAIL.test(s) ? { value: s } : { error: 'not a valid email address' }
    case 'url':
      try {
        const u = new URL(s)
        return u.protocol === 'http:' || u.protocol === 'https:' ? { value: s } : { error: 'must be an http or https link' }
      } catch {
        return { error: 'must be an http or https link' }
      }
    case 'select': {
      const options = input.options ?? []
      return !options.length || options.includes(s) ? { value: s } : { error: `must be one of: ${options.join(', ')}` }
    }
    case 'boolean': {
      const b = s.toLowerCase()
      if (TRUE.includes(b)) return { value: true }
      if (FALSE.includes(b)) return { value: false }
      return { error: 'must be yes or no' }
    }
    case 'date': {
      const ok = DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
      return ok ? { value: s } : { error: 'must be a date as YYYY-MM-DD' }
    }
    case 'json': {
      if (typeof v === 'object' && v !== null) return { value: v }
      try {
        const parsed = JSON.parse(s)
        return typeof parsed === 'object' && parsed !== null ? { value: parsed } : { error: 'must be a JSON object or array' }
      } catch {
        return { error: 'must be a JSON object or array' }
      }
    }
    default:
      return { value: s }
  }
}

/**
 * A row against the schema: each declared input coerced to its type (a missing required one is a problem, a missing
 * optional one is left out or takes its default). Keys the schema does not know are kept, strings trimmed.
 */
export function coerceRow(inputs: WorkflowInput[], row: Record<string, unknown>): { data: Record<string, unknown>; problems: FieldProblem[] } {
  const data: Record<string, unknown> = {}
  const problems: FieldProblem[] = []
  for (const input of inputs) {
    const raw = row[input.name]
    if (isEmpty(raw)) {
      if (input.default !== undefined) data[input.name] = input.default
      else if (input.required) problems.push({ field: input.name, message: 'is required' })
      continue
    }
    const c = coerceValue(input, raw)
    if (c.error) problems.push({ field: input.name, message: c.error })
    else data[input.name] = c.value
  }
  const known = new Set(inputs.map(i => i.name))
  for (const [k, v] of Object.entries(row)) if (!known.has(k) && v !== undefined) data[k] = typeof v === 'string' ? v.trim() : v
  return { data, problems }
}

/** Each input's example, else its default: for previews when no run is picked. Never sent as a run's input. */
export function exampleRow(inputs: WorkflowInput[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const i of inputs) {
    const v = i.example ?? i.default
    if (v !== undefined) out[i.name] = v
  }
  return out
}
