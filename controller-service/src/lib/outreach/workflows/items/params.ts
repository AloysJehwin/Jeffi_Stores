// Reading a node's parameters: dotted paths into collections, the spec's defaults for top-level fields.

import type { FieldSpec, NodeSpec } from '../node-manifest/types'
import { getPath } from './util'

/** The default of a field by dotted path: top-level fields, and children of a collection ('options.batchSize'). */
export function specDefault(spec: Pick<NodeSpec, 'fields'> | null | undefined, name: string): unknown {
  const [head, ...rest] = name.split('.')
  const f = spec?.fields.find(x => x.key === head)
  if (!f) return undefined
  if (!rest.length) return f.default
  let cur: FieldSpec | undefined = f
  for (const k of rest) {
    cur = cur?.fields?.find(x => x.key === k)
    if (!cur) return undefined
  }
  return cur.default
}

/** The raw (unevaluated) parameter: the config's value, else the spec's default, else `fallback`. */
export function rawParam(config: Record<string, unknown>, spec: Pick<NodeSpec, 'fields'> | null | undefined, name: string, fallback?: unknown): unknown {
  const v = getPath(config, name)
  if (v !== undefined) return v
  const d = specDefault(spec, name)
  return d !== undefined ? d : fallback
}

/** True for an n8n expression string ('={{ ... }}' or '=text'). */
export const isExpression = (v: unknown): v is string => typeof v === 'string' && v.startsWith('=')
