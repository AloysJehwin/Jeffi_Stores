// What store content is translated, field by field (infra/docs/plans/DYNAMIC_CONTENT_I18N.md). A new entity is an entry here.
// Never register numbers, prices, quantities, SKUs or other codes, emails, phone numbers or URLs.
import type { PromptLocale } from '@/lib/ai/prompt-locale'
import { CATALOG_ENTITIES } from './entities/catalog'
import { SITE_ENTITIES } from './entities/site'
import { COMMERCE_ENTITIES } from './entities/commerce'
import { MESSAGING_ENTITIES } from './entities/messaging'

export type FieldPolicy = 'translate' | 'transliterate' | 'keep'
/** short: a name or label; long: plain paragraphs; html: rich text whose tags are kept; lines: a text[] column, one item a line. */
export type FieldKind = 'short' | 'long' | 'html' | 'lines'

export type ContentField = {
  policy: FieldPolicy
  kind: FieldKind
  /** SQL reading the source text when it is not a column of the field's name (a jsonb path). */
  column?: string
}

/** Where a field sits, for the admin panel (dynamic fields): a group (block type, policy), a part and an item number. */
export type FieldLabel = { group: string | null; part: string; n: number | null }
export type LoadedSource = { id: string; values: Record<string, string>; labels?: Record<string, FieldLabel> }

/**
 * Text that is not one column per field: paths into a JSON document, key/value settings, generated text. `load` reads
 * the source as the entity is now (labels optional); `field` resolves a dynamic field (absent: `fields` only); `all`
 * lists every id of a small fixed set without a change column (the sweep then re-plans the ids it already translates).
 */
export type ContentSource = {
  load(ids: readonly string[], opts: { liveOnly: boolean }): Promise<LoadedSource[]>
  field?(field: string): ContentField | null
  all?(): Promise<string[]>
}

export type ContentEntity = {
  table: string
  /** Defaults to id. */
  idColumn?: string
  /** Bumped by every write; the change sweep queues rows newer than its cursor. */
  changedColumn: string
  /** Rows worth translating (SQL on the bare table). */
  liveWhere: string
  scopes: { read: string; write: string }
  /** One line for the prompt: what the text is, said of "an Indian online store" (contextFor words it for the others). */
  context: string
  fields: Record<string, ContentField>
  /** Each row is in its author's language (reviews): translated into every store language but its own. */
  perRowLanguage?: boolean
  source?: ContentSource
}

const translate = (kind: FieldKind = 'short'): ContentField => ({ policy: 'translate', kind })

export const CONTENT_ENTITIES = {
  product: {
    table: 'products',
    changedColumn: 'updated_at',
    liveWhere: 'is_active = true',
    scopes: { read: 'products:read', write: 'products:write' },
    context: 'A product listed in an Indian online store.',
    fields: {
      name: translate(),
      short_description: translate('long'),
      description: translate('html'),
      meta_title: translate(),
      meta_description: translate('long'),
      in_the_box: translate('long'),
      usage_instructions: translate('long'),
      care_instructions: translate('long'),
      safety_warnings: translate('long'),
      best_before: translate(),
      replacement_policy: translate('long'),
      ai_who_uses_it: translate('long'),
      ai_application: translate('long'),
      ai_features: translate('lines'),
      ai_use_cases: translate('lines'),
    },
  },
  category: {
    table: 'categories',
    changedColumn: 'updated_at',
    liveWhere: 'is_active = true AND is_draft = false',
    scopes: { read: 'categories:read', write: 'categories:write' },
    context: 'A product category of an Indian online store, shown in menus and listings.',
    fields: {
      name: translate(),
      short_name: translate(),
      tagline: translate(),
      description: translate('long'),
      meta_title: translate(),
      meta_description: translate('long'),
      seo_content: translate('html'),
    },
  },
  ...CATALOG_ENTITIES,
  ...SITE_ENTITIES,
  ...COMMERCE_ENTITIES,
  ...MESSAGING_ENTITIES,
} satisfies Record<string, ContentEntity>

export type ContentEntityName = keyof typeof CONTENT_ENTITIES

export function isContentEntity(value: unknown): value is ContentEntityName {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CONTENT_ENTITIES, value)
}

export function contentEntity(name: ContentEntityName): ContentEntity {
  return CONTENT_ENTITIES[name]
}

/** The entity's line for the prompt: abroad it names the store's country, and the tax ID instead of the GSTIN. */
export function contextFor(name: ContentEntityName, loc: Pick<PromptLocale, 'isIndia' | 'country'>): string {
  const { context } = contentEntity(name)
  return loc.isIndia ? context : context.replace('an Indian online store', `an online store in ${loc.country}`).replace('GSTIN', 'tax ID')
}

export function idColumnOf(name: ContentEntityName): string {
  return (CONTENT_ENTITIES[name] as ContentEntity).idColumn ?? 'id'
}

/** Fields that get a row per language: everything but keep. */
export function queuedFields(name: ContentEntityName): string[] {
  return Object.entries(CONTENT_ENTITIES[name].fields as Record<string, ContentField>)
    .filter(([, f]) => f.policy !== 'keep')
    .map(([field]) => field)
}

export function fieldOf(name: ContentEntityName, field: string): ContentField | null {
  const def = CONTENT_ENTITIES[name] as ContentEntity
  const fields = def.fields as Record<string, ContentField>
  if (Object.prototype.hasOwnProperty.call(fields, field)) return fields[field]
  return def.source?.field?.(field) ?? null
}

/** Fields are paths found in each record, not a fixed list. */
export function hasDynamicFields(name: ContentEntityName): boolean {
  return !!(CONTENT_ENTITIES[name] as ContentEntity).source?.field
}

/** SQL for a field's source text on its table; `alias` qualifies a plain column ('s.'). */
// A lines field is a text[] column: one item a line.
export function fieldSql(name: ContentEntityName, field: string, alias = ''): string {
  const f = fieldOf(name, field)
  if (f?.column) return `(${f.column})`
  return f?.kind === 'lines' ? `array_to_string(${alias}"${field}", E'\\n')` : `${alias}"${field}"`
}

export const CONTENT_ENTITY_NAMES = Object.keys(CONTENT_ENTITIES) as ContentEntityName[]
