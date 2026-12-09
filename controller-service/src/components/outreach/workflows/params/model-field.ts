import { fromAIExpression, fromAIParams, FROM_AI_KEY, type FromAIType } from '@controller/lib/outreach/workflows/expr/from-ai'
import type { FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { exprOf } from '../ndv/data'

// "Defined by the model": under an AI Agent a tool node's field can be left to the model. The switch writes a $fromAI() call
// (the key becomes a parameter of the tool, the description is what the model reads) and the field shows a chip instead of its input.

const TEXT_LIKE = new Set(['text', 'textarea', 'phone', 'number', 'minutes', 'datetime', 'json'])

/** Whether a field may be left to the model: text-like fields, or one that says so; never the resource and operation, nor the tool's own fields. */
export const canBeModelFilled = (f: Pick<FieldSpec, 'key' | 'kind' | 'fromAI' | 'toolOnly'>): boolean =>
  f.key !== 'resource' && f.key !== 'operation' && !f.toolOnly && (f.fromAI ?? TEXT_LIKE.has(f.kind))

/** The type the model is asked for. */
export const fromAITypeOf = (f: Pick<FieldSpec, 'kind'>): FromAIType => (f.kind === 'number' || f.kind === 'minutes' ? 'number' : f.kind === 'boolean' ? 'boolean' : f.kind === 'json' ? 'json' : 'string')

/** A parameter name for a field path ("body", "options" + "city" -> "options_city"): letters, digits and _, starting with a letter. */
export function modelKey(...path: string[]): string {
  const raw = path.join('_').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '')
  const key = (/^[A-Za-z_]/.test(raw) ? raw : `p_${raw}`).slice(0, 40)
  return FROM_AI_KEY.test(key) ? key : 'value'
}

export interface ModelValue {
  key: string
  description: string
  type: FromAIType
}

const ONLY_CALL = /^\$fromAI\([\s\S]*\)$/

/** The $fromAI() a field holds when that is all it holds; null for anything else. */
export function modelValue(value: unknown): ModelValue | null {
  const expr = exprOf(value)?.trim()
  if (!expr || !ONLY_CALL.test(expr)) return null
  const p = fromAIParams({ v: value })[0]
  return p ? { key: p.key, description: p.description, type: p.type } : null
}

export const modelExpression = (m: ModelValue): string => fromAIExpression(m.key, m.description, m.type)
