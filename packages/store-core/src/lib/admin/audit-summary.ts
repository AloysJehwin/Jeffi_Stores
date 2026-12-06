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

const VERB = '(Create|Created|Update|Updated|Delete|Deleted)'
const IMAGE = new RegExp(`^${VERB} image for "(.*)"$`, 's')
const VARIANT_IMAGE = new RegExp(`^${VERB} variant image for "(.*)" / (.*)$`, 's')
const ENTITY = new RegExp(`^${VERB} \\S+ "(.*?)"(?: on "(.*)")?$`, 's')

const actionOf = (verb: string): 'create' | 'update' | 'delete' => (/^create/i.test(verb) ? 'create' : /^update/i.test(verb) ? 'update' : 'delete')

/** The audit entity code as a lower-case noun: `product_variants` reads "product variants". */
export const entityNoun = (t: CodeTranslator, code: string) => codeLabel(t, 'audit.entity', code).toLowerCase()

function valuesOf(t: Translator, row: AuditSummaryRow, params: Record<string, AuditI18nParam> = {}): Record<string, string | number> {
  const out: Record<string, string | number> = { entity: entityNoun(t, row.entity_type) }
  for (const [name, value] of Object.entries(params)) {
    if (value === null || value === undefined) continue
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
