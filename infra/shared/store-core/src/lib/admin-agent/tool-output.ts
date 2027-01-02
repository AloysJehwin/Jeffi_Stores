// Tool results as the model reads them: the same facts in fewer tokens. The stored results keep their shape.

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isEmpty = (v: unknown) => v === null || v === '' || (isObject(v) && !Object.keys(v).length)

/** Records of the same fields, as columns and rows; null when they differ or hold more than plain values. */
function asTable(list: unknown[]): { columns: string[]; rows: unknown[][] } | null {
  if (list.length < 3 || !list.every(isObject)) return null
  const records = list as Record<string, unknown>[]
  const keys = Object.keys(records[0])
  if (!keys.length || !records.every(r => Object.keys(r).length === keys.length && keys.every(k => k in r && (r[k] === null || typeof r[k] !== 'object')))) return null
  const columns = keys.filter(k => records.some(r => !isEmpty(r[k])))
  return columns.length ? { columns, rows: records.map(r => columns.map(k => r[k])) } : null
}

function lean(v: unknown): unknown {
  if (Array.isArray(v)) return asTable(v) ?? v.map(lean)
  if (!isObject(v)) return v
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v)) {
    const l = lean(x)
    if (!isEmpty(l)) out[k] = l
  }
  return out
}

// A schema or a file means what it says, empty values included.
const AS_IT_IS = /^(describe_|list_admin_api_routes|read_|list_repo_files)/

/** One result for the model: empty fields left out, lists of records as columns and rows, cut at `max` characters. */
export function forModel(tool: string, output: unknown, max: number): string {
  let s: string
  if (typeof output === 'string') s = output
  else {
    const json = JSON.stringify(output ?? null)
    s = AS_IT_IS.test(tool) ? json : JSON.stringify(lean(JSON.parse(json)))
  }
  return s.length > max ? `${s.slice(0, max)}… [truncated ${s.length - max} chars]` : s
}
