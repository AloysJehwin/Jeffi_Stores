import { loadFeedPage, readCursor } from '@/lib/catalog/home-feed'
import FeedRow from './FeedRow'
import type { FeedBatch } from './HomeFeedClient'

/** The feed's next rows, rendered on the server for the home page's loader. */
export async function feedBatch(cursor: unknown): Promise<FeedBatch> {
  const offset = readCursor(cursor).drawn
  const page = await loadFeedPage(cursor)
  return {
    rows: page.rows.map((row, i) => ({ key: row.key, node: <FeedRow row={row} index={offset + i} gstEnabled={page.gstEnabled} /> })),
    next: page.next,
    shapes: page.shapes,
  }
}
