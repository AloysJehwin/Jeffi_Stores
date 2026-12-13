import type { FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'

export const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** What a field holds when it was just added: its default, else the empty value of its kind. */
export function emptyValueFor(f: Pick<FieldSpec, 'kind' | 'default' | 'options'> & Partial<Pick<FieldSpec, 'wrap' | 'multiple'>>): unknown {
  if (f.default !== undefined) return f.default
  switch (f.kind) {
    case 'boolean':
      return false
    case 'collection':
    case 'params':
    case 'args':
    case 'mapping':
      return {}
    case 'fixed_collection':
      return f.wrap || f.multiple === false ? {} : []
    case 'assignments':
      return { assignments: [] }
    case 'filter':
      return { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [], combinator: 'and' }
    case 'output_fields':
    case 'labels':
    case 'multiselect':
    case 'conditions':
      return []
    default:
      return ''
  }
}

/** The text a JSON field edits: its object as JSON, or the expression it holds. */
export const jsonText = (v: unknown): string => (typeof v === 'string' ? v : v == null || v === '' ? '' : JSON.stringify(v, null, 2))

/** A fixed JSON field takes an object or a list; empty clears it. */
export function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  if (!text.trim()) return { ok: true, value: '' }
  try {
    const v: unknown = JSON.parse(text)
    return v !== null && typeof v === 'object' ? { ok: true, value: v } : { ok: false }
  } catch {
    return { ok: false }
  }
}
