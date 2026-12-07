// Translation memory: a machine row whose source text was translated before (another record, layout or entity) takes
// that translation instead of a new engine call. The owner's own words win over a machine's, and AI over the free one.
import type { Locale } from '@jeffi/i18n'
import { query, queryMany } from '@/lib/shared/db'
import { fieldOf, type ContentEntityName } from './registry'
import { scriptProblem } from './script'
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

type Remembered = { locale: Locale; source_hash: string; text: string; engine: string | null }

/**
 * Fills these records' missing, out-of-date, failed and queued machine rows from ready rows with the same source.
 * A row queued for AI never takes the free engine's text, and a translation in the wrong script is never copied.
 * Returns how many rows it filled.
 */
export async function reuseTranslations(entity: ContentEntityName, sources: readonly SourceRow[], targets: readonly Locale[]): Promise<number> {
  const want = memoryWant(entity, sources)
  if (!want.ids.length || !targets.length) return 0
  const found = await queryMany<Remembered>(
    `SELECT DISTINCT ON (ct.locale, ct.source_hash) ct.locale, ct.source_hash, ct.text, ct.engine
       FROM content_translations ct
      WHERE ct.status = 'ready' AND ct.locale = ANY($1::text[]) AND ct.source_hash = ANY($2::text[])
        AND ct.text IS NOT NULL AND ct.text <> ''
      ORDER BY ct.locale, ct.source_hash, (ct.origin = 'human') DESC, (ct.engine IS DISTINCT FROM 'free') DESC, ct.translated_at DESC NULLS LAST`,
    [[...targets], want.hashes]
  )
  const originals = new Map(sources.flatMap(s => Object.values(s.values).filter(Boolean).map(text => [sourceHash(text), text] as const)))
  const mem = found.filter(m => !scriptProblem(originals.get(m.source_hash) ?? '', m.text, m.locale))
  if (!mem.length) return 0
  const res = await query(
    `WITH want AS (SELECT * FROM UNNEST($2::text[], $3::text[], $4::text[]) AS w(entity_id, field, hash)),
          mem AS (SELECT * FROM UNNEST($5::text[], $6::text[], $7::text[], $8::text[]) AS m(locale, hash, text, engine))
     INSERT INTO content_translations AS t (entity, entity_id, field, locale, text, source_hash, status, engine, model, translated_at)
     SELECT $1, want.entity_id, want.field, mem.locale, mem.text, mem.hash, 'ready', NULLIF(mem.engine, ''), 'memory', now()
       FROM want JOIN mem ON mem.hash = want.hash
     ON CONFLICT (entity, entity_id, field, locale) DO UPDATE
       SET text = EXCLUDED.text, source_hash = EXCLUDED.source_hash, status = 'ready', engine = EXCLUDED.engine,
           model = 'memory', translated_at = now(), locked_until = NULL, last_error = NULL, attempts = 0, updated_at = now()
     WHERE t.origin = 'machine' AND t.status <> 'ready' AND (t.locked_until IS NULL OR t.locked_until < now())
       AND (t.status <> 'pending' OR t.engine IS DISTINCT FROM 'ai' OR EXCLUDED.engine IS DISTINCT FROM 'free')`,
    [entity, want.ids, want.fields, want.hashes, mem.map(m => m.locale), mem.map(m => m.source_hash), mem.map(m => m.text), mem.map(m => m.engine ?? '')]
  )
  return res.rowCount ?? 0
}
