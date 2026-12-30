import { insertBlock, normalizeDoc, removeBlock, type Block, type PageDoc, type PageRef } from '@jeffi/site-blocks'
import { HOME_FEED, HOME_FEED_BLOCK_ID } from '@/lib/catalog/home-feed-config'

// The endless feed's block on the store homepage's documents: always there to be set up, one per page, under one id.
// Client-safe.

/** Whether a page has the feed: the store's homepage on the website, desktop or phone. */
export const pageHasFeed = (ref: Pick<PageRef, 'audience' | 'surface' | 'page'>) => ref.audience === 'store' && ref.page === 'home' && ref.surface !== 'app'

export const feedBlockOf = (doc: PageDoc | null | undefined): Block | undefined => Object.values(doc?.blocks ?? {}).find(b => b.type === HOME_FEED)

/** The document with its feed block under the shared id; one without gets `from`'s, if it has one. */
export function keepFeedBlock(doc: PageDoc, from?: PageDoc | null): PageDoc {
  const own = Object.values(doc.blocks).filter(b => b.type === HOME_FEED)
  if (own.length === 1 && own[0].id === HOME_FEED_BLOCK_ID) return doc
  const keep = own[0] ?? feedBlockOf(from)
  if (!keep) return doc
  const at = own.length ? doc.order.indexOf(keep.id) : -1
  const rest = own.reduce((d, b) => removeBlock(d, b.id), doc)
  return insertBlock(rest, { ...keep, id: HOME_FEED_BLOCK_ID }, at < 0 ? rest.order.length : at)
}

/** As keepFeedBlock; with no block anywhere a new one goes last, switched off when the Site Controls switch is. */
export function withFeedBlock(doc: PageDoc, ref: Pick<PageRef, 'audience' | 'surface' | 'page'>, on: boolean, from?: PageDoc | null): PageDoc {
  if (!pageHasFeed(ref)) return doc
  const kept = keepFeedBlock(normalizeDoc(doc), from)
  if (feedBlockOf(kept)) return kept
  const block: Block = { id: HOME_FEED_BLOCK_ID, type: HOME_FEED, v: 1, props: { config: {} }, ...(on ? {} : { visibility: { hidden: true } }) }
  return insertBlock(kept, block)
}
