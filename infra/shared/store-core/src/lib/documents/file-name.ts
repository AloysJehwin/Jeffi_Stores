import { contentDisposition, documentFileName, readDocumentNames, ruleOf, type NameFacts, type NamedDocument } from '@jeffi/api-contracts'
import { query } from '@/lib/shared/db'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'

export type FileFacts = Omit<NameFacts, 'timeZone' | 'store' | 'at'>

/** A downloaded document's file name by the store's rule (Site Controls › Numbers). Never fails a download. */
export async function storeFileName(kind: NamedDocument, facts: FileFacts, ext = 'pdf'): Promise<string> {
  const db = { query: (text: string, params?: unknown[]) => query(text, params) }
  const [names, region] = await Promise.all([readDocumentNames(db), getStoreRegion().catch(() => INDIA_REGION)])
  const store = ruleOf(names, kind).includes('{store}')
    ? await db.query(`SELECT value FROM site_settings WHERE key = $1`, ['business_name']).then(r => r.rows[0]?.value as string | undefined, () => undefined)
    : undefined
  return documentFileName(names, kind, { ...facts, store, timeZone: region.timeZone }, ext)
}

/** The same as a Content-Disposition header. */
export const storeDisposition = async (kind: NamedDocument, facts: FileFacts, o: { ext?: string; inline?: boolean } = {}): Promise<string> =>
  contentDisposition(await storeFileName(kind, facts, o.ext), o.inline)
