// Line item names in the document's language (infra/docs/plans/DYNAMIC_CONTENT_I18N.md, "Messages and documents"): the
// store's translation of exactly the name kept on the line, matched on its source hash, so a product renamed since
// the sale shows only the name it was sold under.
import { createHash } from 'node:crypto'
import { queryMany } from '@jeffi/tenancy'
import { documentLocale, type LocaleFields } from './doc-text'
import { drawableLocale, localeScript, scriptFonts } from './doc-fonts'

// Same as store-core's sourceHash: whitespace at the ends never changes a translation.
const hashOf = (text: string) => createHash('sha256').update(text.trim()).digest('hex')

/** name → its translation in `locale`, for the names the store has one for. Never throws. */
export async function nameTranslations(names: readonly (string | null | undefined)[], locale: string): Promise<Map<string, string>> {
  const byHash = new Map<string, string>()
  for (const n of names) if (typeof n === 'string' && n.trim()) byHash.set(hashOf(n), n)
  const out = new Map<string, string>()
  if (!byHash.size) return out
  try {
    const rows = await queryMany<{ source_hash: string; text: string | null }>(
      `SELECT DISTINCT ON (source_hash) source_hash, text FROM content_translations
        WHERE entity = 'product' AND field = 'name' AND locale = $1 AND status IN ('ready', 'stale')
          AND text IS NOT NULL AND source_hash = ANY($2::text[])
        ORDER BY source_hash, (origin = 'human') DESC, translated_at DESC NULLS LAST`,
      [locale, [...byHash.keys()]]
    )
    for (const r of rows) {
      const name = byHash.get(r.source_hash)
      const text = r.text?.trim()
      if (name && text && text !== name.trim()) out.set(name, text)
    }
  } catch {}
  return out
}

/**
 * The items with `key` in the document's language. 'both' keeps the name sold under and adds the translation on a
 * second line (tax invoices, receipts: the record keeps its own words); 'replace' shows only the translation.
 */
export async function inDocumentLanguage<T extends Record<string, any>>(items: readonly T[], row: LocaleFields, key: keyof T & string, mode: 'both' | 'replace'): Promise<T[]> {
  const wanted = documentLocale(row)
  const script = localeScript(wanted)
  // Every caller draws an invoice or a quotation: without the script's font a translation would print blank, so the names stay as sold.
  const locale = drawableLocale(wanted, script ? await scriptFonts([script]) : [], { mirrored: true })
  const names = await nameTranslations(items.map(i => i[key]), locale)
  if (!names.size) return [...items]
  return items.map(i => {
    const local = names.get(i[key])
    return local ? { ...i, [key]: mode === 'both' ? `${i[key]}\n${local}` : local } : i
  })
}
