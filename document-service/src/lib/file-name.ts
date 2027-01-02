import { contentDisposition, documentFileName, readDocumentNames, ruleOf, type NameFacts, type NamedDocument } from '@jeffi/api-contracts'
import { INDIA_REGION } from '@jeffi/i18n'
import { numberDb } from './numbering'
import { getStoreRegion } from './store-region'

export type FileFacts = Omit<NameFacts, 'timeZone' | 'store' | 'at'>

/** A downloaded document's file name by the store's rule (Admin › Site Controls › Numbers), as store-core's. */
export async function storeFileName(kind: NamedDocument, facts: FileFacts, ext = 'pdf'): Promise<string> {
  const [names, region] = await Promise.all([readDocumentNames(numberDb), getStoreRegion().catch(() => null)])
  const store = ruleOf(names, kind).includes('{store}')
    ? await numberDb.query(`SELECT value FROM site_settings WHERE key = $1`, ['business_name']).then(r => r.rows[0]?.value as string | undefined, () => undefined)
    : undefined
  return documentFileName(names, kind, { ...facts, store, timeZone: region?.timeZone ?? INDIA_REGION.timeZone }, ext)
}

export const storeDisposition = async (kind: NamedDocument, facts: FileFacts, inline = false): Promise<string> => contentDisposition(await storeFileName(kind, facts), inline)
