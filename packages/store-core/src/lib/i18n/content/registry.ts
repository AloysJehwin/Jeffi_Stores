// What store content is translated, field by field (docs/plans/DYNAMIC_CONTENT_I18N.md). A new entity is an entry here.
// Never register numbers, prices, quantities, SKUs or other codes, emails, phone numbers or URLs.
import { MESSAGING_ENTITIES } from './entities/messaging'

export type FieldPolicy = 'translate' | 'transliterate' | 'keep'
/** short: a name or label; long: plain paragraphs; html: rich text whose tags are kept. */
export type FieldKind = 'short' | 'long' | 'html'

export type ContentField = {
  policy: FieldPolicy
  kind: FieldKind
  /** SQL reading the source text when it is not a column of the field's name (a jsonb path). */
  column?: string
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
  /** One line for the prompt: what the text is. */
  context: string
  fields: Record<string, ContentField>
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
  ...MESSAGING_ENTITIES,
} satisfies Record<string, ContentEntity>

export type ContentEntityName = keyof typeof CONTENT_ENTITIES

export function isContentEntity(value: unknown): value is ContentEntityName {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CONTENT_ENTITIES, value)
}

export function contentEntity(name: ContentEntityName): ContentEntity {
  return CONTENT_ENTITIES[name]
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
  const fields = CONTENT_ENTITIES[name].fields as Record<string, ContentField>
  return Object.prototype.hasOwnProperty.call(fields, field) ? fields[field] : null
}

/** SQL for a field's source text on its table; `alias` qualifies a plain column ('s.'). */
export function fieldSql(name: ContentEntityName, field: string, alias = ''): string {
  const column = fieldOf(name, field)?.column
  return column ? `(${column})` : `${alias}"${field}"`
}

export const CONTENT_ENTITY_NAMES = Object.keys(CONTENT_ENTITIES) as ContentEntityName[]
