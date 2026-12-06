// On-demand translation of text one person wrote to another (RFQ notes and messages, quotation notes). These are not
// content entities: the viewer asks, one gateway call (billed as content_translation) translates the text into their
// language, and text_translations keeps it for the next viewer of the same words.
import type { Locale } from '@jeffi/i18n'
import { query, queryOne } from '@/lib/shared/db'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { readsIn, type OnDemandKind } from './on-demand-shared'
import { sourceHash } from './source'
import { translateBatch } from './translate'

export { ON_DEMAND_KINDS, onDemandQuery, readsIn, type OnDemandKind } from './on-demand-shared'

const MAX_CHARS = 4000
const CONTEXT = 'Each value is a note or message between a business buyer and the store about a quote request.'

// Each kind's text and the buyer it belongs to (null when the quotation came from no RFQ).
const SOURCE_SQL: Record<OnDemandKind, string> = {
  rfq_note: 'SELECT notes AS text, user_id AS buyer FROM business_rfqs WHERE id = $1',
  rfq_admin_note: 'SELECT admin_note AS text, user_id AS buyer FROM business_rfqs WHERE id = $1',
  rfq_item_note: 'SELECT i.notes AS text, r.user_id AS buyer FROM business_rfq_items i JOIN business_rfqs r ON r.id = i.rfq_id WHERE i.id = $1',
  rfq_message: 'SELECT m.message AS text, r.user_id AS buyer FROM rfq_messages m JOIN business_rfqs r ON r.id = m.rfq_id WHERE m.id = $1',
  quotation_note:
    'SELECT q.notes AS text, r.user_id AS buyer FROM quotations q LEFT JOIN business_rfqs r ON r.converted_quotation_id = q.id WHERE q.id = $1 LIMIT 1',
}

/** The text a reference points at and its buyer; null when there is no such text. */
export async function onDemandSource(kind: OnDemandKind, id: string): Promise<{ text: string; buyer: string | null } | null> {
  const row = await queryOne<{ text: string | null; buyer: string | null }>(SOURCE_SQL[kind], [id])
  const text = row?.text?.trim()
  return text ? { text, buyer: row?.buyer ?? null } : null
}

/** The text in `locale`: as it is when it already reads so, else the kept translation, else a new one. Null on failure. */
export async function translateOnDemand(text: string, locale: Locale): Promise<string | null> {
  const source = text.trim()
  if (!source || source.length > MAX_CHARS) return null
  if (readsIn(source, locale)) return source
  const hash = sourceHash(source)
  try {
    const kept = await queryOne<{ text: string }>('SELECT text FROM text_translations WHERE source_hash = $1 AND locale = $2', [hash, locale])
    if (kept) return kept.text
    const out = await translateBatch({
      locale,
      policy: 'translate',
      context: CONTEXT,
      glossary: [],
      items: [{ key: 't', text: source, kind: 'long' }],
      cacheNamespace: (await resolveTenant())?.tenantId ?? 'platform',
    })
    const value = out.values.t
    if (!value) return null
    await query(
      'INSERT INTO text_translations (source_hash, locale, text, model) VALUES ($1, $2, $3, $4) ON CONFLICT (source_hash, locale) DO NOTHING',
      [hash, locale, value, out.model]
    )
    return value
  } catch (err) {
    console.warn('[content-translation] on-demand translation failed:', (err as Error).message)
    return null
  }
}
