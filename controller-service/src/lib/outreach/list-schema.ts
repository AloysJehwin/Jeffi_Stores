import * as XLSX from 'xlsx'
import type { InputSpec } from './agent/types'
import { getAgent } from './agent/skill/store'
import { SHOWCASE_PROGRAM } from './agent/jobs'
import { columnKey, ImportError } from './import'
import { DND_STATUSES, LANGUAGES } from './types'

// The fields a list has depend on its agent: Showcase agents take contact columns, task agents their declared inputs.

export const STATUS_COLUMNS = ['jeffi_id', 'jeffi_status', 'jeffi_last_attempt', 'jeffi_outcome', 'jeffi_synced_at'] as const
export type ListMode = 'contacts' | 'jobs'

export interface ListField {
  name: string
  type: string
  required: boolean
  description: string | null
  example: string
  enum: string[] | null
}

export interface AgentListSpec {
  skillId: string | null
  title: string
  mode: ListMode
  program: string
  fields: ListField[]
  /** The field holding the number the agent reaches. */
  phoneField: string
  /** Jobs mode: the agent's declared inputs. */
  inputs: Record<string, InputSpec> | null
}

const SHOWCASE_FIELDS: ListField[] = [
  { name: 'business_name', type: 'text', required: true, description: 'The business to call', example: 'Sharma Sweets', enum: null },
  { name: 'phone', type: 'phone', required: true, description: 'Indian mobile number', example: '+919876543210', enum: null },
  { name: 'source', type: 'text', required: true, description: 'Where this lead came from', example: 'google_maps', enum: null },
  { name: 'owner_name', type: 'text', required: false, description: 'Owner or contact person', example: 'Ramesh Sharma', enum: null },
  { name: 'category', type: 'text', required: false, description: null, example: 'Sweet shop', enum: null },
  { name: 'city', type: 'text', required: false, description: null, example: 'Jaipur', enum: null },
  { name: 'address', type: 'text', required: false, description: null, example: 'MI Road', enum: null },
  { name: 'language', type: 'language', required: false, description: 'Language to call in', example: 'hi', enum: [...LANGUAGES] },
  { name: 'dnd_status', type: 'enum', required: false, description: 'A dnd row is rejected', example: 'clear', enum: [...DND_STATUSES] },
  { name: 'notes', type: 'text', required: false, description: null, example: '', enum: null },
  { name: 'google_maps_url', type: 'url', required: false, description: null, example: '', enum: null },
  { name: 'website', type: 'text', required: false, description: 'Leave blank or "none": a business with a website is rejected', example: '', enum: null },
]

const SAMPLE: Record<string, string> = {
  phone: '+919876543210', text: 'text', email: 'name@example.com', number: '1', money: '499', date: '2026-12-01', datetime: '2026-12-01T10:00:00+05:30',
  url: 'https://example.com', boolean: 'yes', language: 'en', order_ref: '1001', checkout_ref: 'cart:<user id>', product_ref: '<product id>', customer_ref: '<customer id>',
}

/** The agent's list fields. A null skillId is the built-in Showcase agent. */
export async function agentListSpec(skillId: string | null): Promise<AgentListSpec> {
  if (!skillId) return { skillId: null, title: 'Showcase (built-in)', mode: 'contacts', program: SHOWCASE_PROGRAM, fields: SHOWCASE_FIELDS, phoneField: 'phone', inputs: null }
  const agent = await getAgent(skillId)
  if (!agent) throw new ImportError('Agent not found', 404)
  if (agent.archived) throw new ImportError('That agent is archived', 400)
  const meta = agent.resolved.skill.meta
  const inputs = Object.entries(meta.inputs)
  if (!inputs.length) return { skillId, title: meta.title, mode: 'contacts', program: SHOWCASE_PROGRAM, fields: SHOWCASE_FIELDS, phoneField: 'phone', inputs: null }
  const fields: ListField[] = inputs.map(([name, s]) => ({
    name,
    type: s.type,
    required: s.required,
    description: s.description ?? (s.role === 'contact' ? 'The number the agent reaches' : s.role === 'name' ? 'Their name' : s.role === 'language' ? 'Their language' : null),
    example: s.type === 'enum' ? s.enum?.[0] ?? 'value' : SAMPLE[s.type] ?? 'value',
    enum: s.type === 'enum' ? s.enum : s.type === 'language' ? [...LANGUAGES] : null,
  }))
  return { skillId, title: meta.title, mode: 'jobs', program: SHOWCASE_PROGRAM, fields, phoneField: inputs.find(([, s]) => s.role === 'contact')?.[0] ?? 'phone', inputs: meta.inputs }
}

const ALIASES: Record<string, string[]> = {
  phone: ['mobile', 'phonenumber', 'mobilenumber', 'contact', 'contactnumber', 'whatsapp'],
  business_name: ['business', 'shop', 'shopname', 'company', 'name'],
  owner_name: ['owner', 'contactperson'],
  google_maps_url: ['maps', 'mapsurl', 'googlemaps'],
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** { field: header } for every field a header matches by name (or a common alias); the rest are left out. */
export function autoMap(fields: ListField[], headers: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  const taken = new Set<string>()
  for (const pass of [0, 1]) {
    for (const f of fields) {
      if (out[f.name]) continue
      const wanted = pass === 0 ? [norm(f.name)] : (ALIASES[f.name] ?? [])
      const hit = headers.find(h => !taken.has(h) && wanted.includes(norm(h)))
      if (hit) {
        out[f.name] = hit
        taken.add(hit)
      }
    }
  }
  return out
}

/** The mapping to use: the saved/supplied one where the header exists, auto-matched for the rest. */
export function resolveMapping(fields: ListField[], headers: string[], given?: Record<string, string> | null): Record<string, string> {
  const keys = new Map(headers.map(h => [columnKey(h), h]))
  const out: Record<string, string> = {}
  for (const f of fields) {
    const g = given?.[f.name]
    const hit = g ? keys.get(columnKey(g)) : undefined
    if (hit) out[f.name] = hit
  }
  const auto = autoMap(fields.filter(f => !out[f.name]), headers.filter(h => !Object.values(out).includes(h)))
  return { ...out, ...auto }
}

export function missingRequired(fields: ListField[], mapping: Record<string, string>): string[] {
  return fields.filter(f => f.required && !mapping[f.name]).map(f => f.name)
}

export function templateHeaders(spec: AgentListSpec, withStatus = false): string[] {
  return [...spec.fields.map(f => f.name), ...(withStatus ? STATUS_COLUMNS : [])]
}

export function templateMatrix(spec: AgentListSpec, withStatus = false, example = true): string[][] {
  const head = templateHeaders(spec, withStatus)
  return example ? [head, [...spec.fields.map(f => f.example), ...(withStatus ? STATUS_COLUMNS.map(() => '') : [])]] : [head]
}

function notesMatrix(spec: AgentListSpec): string[][] {
  return [
    ['field', 'required', 'type', 'allowed values / notes'],
    ...spec.fields.map(f => [f.name, f.required ? 'yes' : 'no', f.type, [f.enum ? `one of: ${f.enum.join(', ')}` : '', f.description ?? ''].filter(Boolean).join('. ')]),
    [],
    ['Keep the header row as row 1. Columns starting with jeffi_ are written by Jeffi Stores; leave them alone.'],
  ]
}

export function templateXlsx(spec: AgentListSpec, withStatus = false, dataTab = 'Template', example = true): Buffer {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(templateMatrix(spec, withStatus, example)), dataTab)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(notesMatrix(spec)), 'Notes')
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

export function templateCsv(spec: AgentListSpec): string {
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return templateMatrix(spec).map(r => r.map(q).join(',')).join('\n') + '\n'
}
