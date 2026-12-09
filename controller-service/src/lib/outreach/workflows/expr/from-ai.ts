import { collectExpressions } from './scan'

// $fromAI(key, description?, type?, default?) marks a field of a node used as an agent's tool as "the model fills this" (n8n's
// $fromAI). The key becomes a parameter of the tool; when the agent calls it, the value it gave stands in. Outside a tool call it gives
// the default (or nothing). Browser-safe: the editor and the tool compiler both read the parameters from here.

export const FROM_AI_TYPES = ['string', 'number', 'boolean', 'json'] as const
export type FromAIType = (typeof FROM_AI_TYPES)[number]

export interface FromAIParam {
  key: string
  description: string
  type: FromAIType
  default?: unknown
  /** The field it came from (dotted for nested values). */
  field: string
}

export const FROM_AI_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/

// One string or number literal: '…', "…" or a number.
const LIT = String.raw`(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?|true|false)`
const CALL = new RegExp(String.raw`\$fromAI\(\s*(${LIT})\s*(?:,\s*(${LIT})\s*)?(?:,\s*(${LIT})\s*)?(?:,\s*(${LIT})\s*)?\)`, 'g')

function literal(raw: string | undefined): unknown {
  if (raw === undefined) return undefined
  if (raw.startsWith("'") || raw.startsWith('"')) return raw.slice(1, -1).replace(/\\(.)/g, '$1')
  if (raw === 'true' || raw === 'false') return raw === 'true'
  return Number(raw)
}

/** Every $fromAI() in a node's config, first one per key wins. Keys that are not plain names are dropped. */
export function fromAIParams(config: Record<string, unknown>): FromAIParam[] {
  const out = new Map<string, FromAIParam>()
  for (const [field, v] of Object.entries(config ?? {})) {
    for (const { expr, field: at } of collectExpressions(v, field)) {
      for (const m of expr.matchAll(CALL)) {
        const key = String(literal(m[1]) ?? '')
        if (!FROM_AI_KEY.test(key) || out.has(key)) continue
        const t = String(literal(m[3]) ?? 'string')
        out.set(key, {
          key,
          description: String(literal(m[2]) ?? '').slice(0, 300),
          type: (FROM_AI_TYPES as readonly string[]).includes(t) ? (t as FromAIType) : 'string',
          ...(m[4] !== undefined ? { default: literal(m[4]) } : {}),
          field: at,
        })
      }
    }
  }
  return [...out.values()]
}

/** The JSON Schema of a tool's parameters: one property per $fromAI key; those without a default are required. */
export function fromAISchema(params: readonly FromAIParam[]): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  for (const p of params) {
    const type = p.type === 'json' ? undefined : p.type
    properties[p.key] = { ...(type ? { type } : {}), description: p.description || p.key }
    if (p.default === undefined) required.push(p.key)
  }
  return { type: 'object', properties, required, additionalProperties: false }
}

/** The text the "Defined by the model" switch writes into a field. */
export const fromAIExpression = (key: string, description = '', type: FromAIType = 'string'): string =>
  `{{= $fromAI('${key}', '${description.replace(/['\\]/g, '')}', '${type}') }}`

/** True when the value holds a $fromAI() call. */
export const usesFromAI = (v: unknown): boolean => {
  for (const { expr } of collectExpressions(v, '')) if (/\$fromAI\s*\(/.test(expr)) return true
  return false
}
