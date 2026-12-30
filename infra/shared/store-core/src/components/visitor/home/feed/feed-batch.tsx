import { useTranslations } from 'next-intl'
import { loadFeedPage, readCursor } from '@/lib/catalog/home-feed'
import { feedAutoLoads, firstFeedShapes, type HomeFeedConfig } from '@/lib/catalog/home-feed-config'
import type { HomeFeedSettings } from '@/lib/catalog/homepage-model'
import { getStoreRegion } from '@/lib/region/store-region-server'
import FeedRow from './FeedRow'
import HomeFeedClient, { type FeedBatch, type LoadFeed } from './HomeFeedClient'
import { FEED_INTRO, FEED_INTRO_TITLE } from './feed-classes'

/** The feed's next rows, rendered on the server for the home page's loader. */
export async function feedBatch(cursor: unknown, config?: HomeFeedConfig): Promise<FeedBatch> {
  const offset = readCursor(cursor).drawn
  const [page, region] = await Promise.all([loadFeedPage(cursor, config), getStoreRegion()])
  return {
    // By position: a feed that starts over draws the same row again.
    rows: page.rows.map((row, i) => ({ key: `${offset + i}:${row.key}`, node: <FeedRow row={row} index={offset + i} gstEnabled={page.gstEnabled} currency={region.currency} /> })),
    next: page.next,
    shapes: page.shapes,
  }
}

/** The feed on the live homepage; `load` re-reads the owner's settings on every call. */
export function HomeFeed({ settings, load }: { settings: HomeFeedSettings; load: LoadFeed }) {
  const { config, title, endLabel, endHref } = settings
  return (
    <HomeFeedClient
      load={load}
      autoLoads={feedAutoLoads(config)}
      firstShapes={firstFeedShapes(config)}
      title={title}
      end={config.browseAll ? { label: endLabel, href: endHref } : null}
      backToTop={config.backToTop}
    />
  )
}

function MoreNote() {
  const t = useTranslations('storefront.home')
  return <p className="container mx-auto px-4 py-6 text-center text-sm text-foreground-muted">{t('preview.feedMore')}</p>
}

/** The feed in the Site Builder canvas and draft previews: its first rows, drawn with the page. */
export async function FeedPreview({ settings }: { settings: HomeFeedSettings }) {
  const { rows } = await feedBatch(null, settings.config)
  if (!rows.length) return null
  return (
    <div data-block-id={settings.blockId} data-home-feed="">
      {settings.title && (
        <div className={FEED_INTRO}>
          <h2 className={`ui-heading ${FEED_INTRO_TITLE}`}>{settings.title}</h2>
        </div>
      )}
      {rows.map(r => (
        <div key={r.key}>{r.node}</div>
      ))}
      <MoreNote />
    </div>
  )
}
