// Translation memory: a queued machine row whose source text was translated before (another record, layout or
// entity) takes that translation instead of a new gateway call. The owner's own words win over a machine's.
import type { Locale } from '@jeffi/i18n'
import { query } from '@/lib/shared/db'
import { fieldOf, type ContentEntityName } from './registry'
import { sourceHash, type SourceRow } from './source'

export type MemoryWant = { ids: string[]; fields: string[]; hashes: string[] }

/** Pure: the (record, field, source hash) triples worth looking up. Transliterated fields never borrow a translation. */
export function memoryWant(entity: ContentEntityName, sources: readonly SourceRow[]): MemoryWant {
  const want: MemoryWant = { ids: [], fields: [], hashes: [] }
  for (const s of sources) {
    for (const [field, text] of Object.entries(s.values)) {
      if (!text || fieldOf(entity, field)?.policy !== 'translate') continue
      want.ids.push(s.id)
      want.fields.push(field)
      want.hashes.push(sourceHash(text))
    }
  }
  return want
}

/** Fills pending machine rows of these records from ready rows with the same source. Returns how many. */
export async function reuseTranslations(entity: ContentEntityName, sources: readonly SourceRow[], targets: readonly Locale[]): Promise<number> {
  const want = memoryWant(entity, sources)
  if (!want.ids.length || !targets.length) return 0
  const res = await query(
    `WITH want AS (SELECT * FROM UNNEST($2::text[], $3::text[], $4::text[]) AS w(entity_id, field, hash)),
          mem AS (
            SELECT DISTINCT ON (ct.locale, ct.source_hash) ct.locale, ct.source_hash, ct.text
              FROM content_translations ct
             WHERE ct.status = 'ready' AND ct.locale = ANY($5::text[]) AND ct.source_hash = ANY($4::text[])
               AND ct.text IS NOT NULL AND ct.text <> ''
             ORDER BY ct.locale, ct.source_hash, (ct.origin = 'human') DESC, ct.translated_at DESC NULLS LAST)
     UPDATE content_translations t
        SET text = mem.text, source_hash = mem.source_hash, status = 'ready', model = 'memory', translated_at = now(),
            locked_until = NULL, last_error = NULL, attempts = 0, updated_at = now()
       FROM want JOIN mem ON mem.source_hash = want.hash
      WHERE t.entity = $1 AND t.entity_id = want.entity_id AND t.field = want.field AND t.locale = mem.locale
        AND t.origin = 'machine' AND t.status = 'pending' AND (t.locked_until IS NULL OR t.locked_until < now())`,
    [entity, want.ids, want.fields, want.hashes, [...targets]]
  )
  return res.rowCount ?? 0
}
