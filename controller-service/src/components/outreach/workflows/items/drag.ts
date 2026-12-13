// Dragging a field from the input panel onto a parameter: the drag data is the NDV one the schema and JSON views already set
// ({ root, segments }); here the root is 'json' (the direct parent) or 'node:<Name>' (any other node).

import { NDV_MIME } from '../ndv/data'

export const NODE_ROOT = 'node:'
const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/
const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

/** `.a[0]['odd key']` for a path. */
export function accessor(segments: readonly (string | number)[]): string {
  return segments.map(s => (typeof s === 'number' || /^\d+$/.test(String(s)) ? `[${s}]` : IDENT.test(String(s)) ? `.${s}` : `[${quote(String(s))}]`)).join('')
}

/** `$json.a.b`, or `$('Node Name').item.json.a.b` for a node that is not the direct parent. */
export const exprFor = (root: string, segments: readonly (string | number)[]): string =>
  `${root.startsWith(NODE_ROOT) ? `$(${quote(root.slice(NODE_ROOT.length))}).item.json` : '$json'}${accessor(segments)}`

/** The text a drop or a click inserts. */
export const tokenFor = (root: string, segments: readonly (string | number)[]): string => `{{ ${exprFor(root, segments)} }}`

export interface FieldDrag {
  root: string
  segments: (string | number)[]
}

export function readDrop(e: { dataTransfer: DataTransfer }): FieldDrag | null {
  const raw = e.dataTransfer.getData(NDV_MIME)
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as FieldDrag
    return v && typeof v.root === 'string' && Array.isArray(v.segments) ? v : null
  } catch {
    return null
  }
}

export const hasField = (e: { dataTransfer: DataTransfer }) => e.dataTransfer.types.includes(NDV_MIME)

export { NDV_MIME }

/** A stored value as editor text: expressions lose their '='. */
export const isExpression = (v: unknown): v is string => typeof v === 'string' && v.startsWith('=')
export const exprText = (v: unknown): string => (isExpression(v) ? v.slice(1) : typeof v === 'string' ? v : v == null ? '' : String(v))

/** The value after inserting a token into a fixed or expression value: always an expression. */
export function insertToken(value: unknown, token: string, pos?: number | null): string {
  const text = exprText(value)
  const at = pos == null || pos < 0 || pos > text.length ? text.length : pos
  return `=${text.slice(0, at)}${token}${text.slice(at)}`
}
