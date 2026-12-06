// An audit row's summary in the reader's language. New rows carry `metadata.i18n` (a catalog key and its params);
// rows the audit trigger wrote are read back from their action, table and quoted name; anything else shows the stored English.
import { codeLabel, type CodeTranslator } from '@/lib/i18n/code-label'

export type AuditI18nParam = string | number | boolean | null | undefined
export type AuditI18n = { key: string; params?: Record<string, AuditI18nParam> }

type Translator = CodeTranslator & ((key: string, values?: Record<string, string | number>) => string)

export type AuditSummaryRow = {
  action: string
  entity_type: string
  summary: string | null
  metadata?: Record<string, unknown> | null
}

/** A client-supplied key and params, kept only when well-formed: a short dotted key and plain values. */
export function cleanAuditI18n(input: unknown): AuditI18n | undefined {
  const raw = input as { key?: unknown; params?: unknown } | null
  if (!raw || typeof raw.key !== 'string' || !/^[A-Za-z0-9_.]{1,80}$/.test(raw.key)) return undefined
  const params: Record<string, AuditI18nParam> = {}
  if (raw.params && typeof raw.params === 'object' && !Array.isArray(raw.params)) {
    for (const [name, value] of Object.entries(raw.params as Record<string, unknown>)) {
      if (/^[A-Za-z0-9_]{1,40}$/.test(name) && (value === null || ['string', 'number', 'boolean'].includes(typeof value))) params[name] = typeof value === 'string' ? value.slice(0, 500) : (value as AuditI18nParam)
    }
  }
  return { key: raw.key, params }
}

const VERB = '(Create|Created|Update|Updated|Delete|Deleted)'
const IMAGE = new RegExp(`^${VERB} image for "(.*)"$`, 's')
const VARIANT_IMAGE = new RegExp(`^${VERB} variant image for "(.*)" / (.*)$`, 's')
const ENTITY = new RegExp(`^${VERB} \\S+ "(.*?)"(?: on "(.*)")?$`, 's')

const actionOf = (verb: string): 'create' | 'update' | 'delete' => (/^create/i.test(verb) ? 'create' : /^update/i.test(verb) ? 'update' : 'delete')

/** The audit entity code as a lower-case noun: `product_variants` reads "product variants". */
export const entityNoun = (t: CodeTranslator, code: string) => codeLabel(t, 'audit.entity', code).toLowerCase()

/** Params holding codes the catalog words: a sign-in method, a list of them (joined as the summary reads), a surface. */
const CODE_PARAMS: Record<string, { prefix: string; join?: string }> = {
  factor: { prefix: 'audit.factor' },
  factors: { prefix: 'audit.factor', join: ' + ' },
  order: { prefix: 'audit.factor', join: ', ' },
  surface: { prefix: 'audit.surface' },
}

function valuesOf(t: Translator, row: AuditSummaryRow, params: Record<string, AuditI18nParam> = {}): Record<string, string | number> {
  const out: Record<string, string | number> = { entity: entityNoun(t, row.entity_type) }
  for (const [name, value] of Object.entries(params)) {
    if (value === null || value === undefined) continue
    if (name === 'reasons' && typeof value === 'string') {
      const items = value.split(',').filter(Boolean).map(part => {
        const [reason, count] = part.split(':')
        return t(`audit.reason.${reason}`, { count: Number(count) })
      })
      out[name] = items.length ? ` (${items.join(', ')})` : ''
      continue
    }
    const code = CODE_PARAMS[name]
    if (code && typeof value === 'string') {
      const word = (c: string) => (t.has(`${code.prefix}.${c}`) ? t(`${code.prefix}.${c}`) : c)
      out[name] = code.join ? value.split(',').filter(Boolean).map(word).join(code.join) : word(value)
      continue
    }
    out[name] = typeof value === 'boolean' ? (value ? 'yes' : 'no') : value
  }
  if (!out.owner) out.owner = t('audit.summary.anotherAdmin')
  return out
}

export function auditSummaryText(t: Translator, row: AuditSummaryRow): string {
  const stored = row.summary ?? ''
  const i18n = row.metadata?.i18n as AuditI18n | undefined
  if (i18n?.key && t.has(`audit.summary.${i18n.key}`)) return t(`audit.summary.${i18n.key}`, valuesOf(t, row, i18n.params))
  if (row.metadata?.auto !== true) return stored
  const variantImage = stored.match(VARIANT_IMAGE)
  if (variantImage) return t('audit.summary.auto.variantImage', { ...valuesOf(t, row), action: actionOf(variantImage[1]), product: variantImage[2], variant: variantImage[3] })
  const image = stored.match(IMAGE)
  if (image) return t('audit.summary.auto.image', { ...valuesOf(t, row), action: actionOf(image[1]), name: image[2] })
  const entity = stored.match(ENTITY)
  if (!entity) return stored
  const base = { ...valuesOf(t, row), action: actionOf(entity[1]), name: entity[2] }
  return entity[3] !== undefined ? t('audit.summary.auto.child', { ...base, product: entity[3] }) : t('audit.summary.auto.entity', base)
}
