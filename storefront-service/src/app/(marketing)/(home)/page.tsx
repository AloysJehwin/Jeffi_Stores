import ReviewCouponPopup from '@/components/visitor/ReviewCouponPopup'
import HomeSections, { sectionNodes } from '@/components/visitor/home/HomeSections'
import { FeedPreview, HomeFeed, feedBatch } from '@/components/visitor/home/feed/feed-batch'
import { buildHomeModel, homeFeedSettings, homeSections } from '@/lib/catalog/homepage-model'
import { isCrawler } from '@/lib/catalog/web-surface'
import { previewRows } from '@/lib/site/preview'

export const revalidate = 120

export default async function HomePage({ searchParams }: { searchParams: Promise<{ layout?: string; preview?: string }> }) {
  const params = await searchParams
  // Admin preview: a signed token names the draft to render (a homepage draft, or a Site Builder draft whose blocks the
  // editor's canvas selects). Same model the app reads from GET /api/home; phones get the mobile web layout.
  const { surface, draft, selectable } = await previewRows(params.preview, params.layout)
  // The editor's canvas gets every block at once. Crawlers and previews get the first row with the page and the rest
  // streamed into the same response; visitors get the first row and the rest as they scroll near it.
  // After the store's sections, the endless feed as the owner set it up: visitors only, with its first rows in a preview.
  let body
  let feed = null
  const crawler = !selectable && !draft && (await isCrawler())
  const settings = crawler ? null : await homeFeedSettings({ surface, draft })
  if (selectable) {
    const { sections, data } = await buildHomeModel({ surface, draft })
    body = <HomeSections sections={sections} data={data} selectable />
  } else {
    const { sections, load } = await homeSections({ surface, draft })
    if (draft || crawler) body = <HomeSections sections={sections} load={load} />
    else {
      async function loadSections(ids: string[]) {
        'use server'
        return sectionNodes(ids, await homeSections({ surface }))
      }
      body = <HomeSections sections={sections} load={load} loadSections={loadSections} />
      if (settings) {
        async function loadFeed(cursor: unknown) {
          'use server'
          const now = await homeFeedSettings({ surface })
          return now ? feedBatch(cursor, now.config) : { rows: [], next: null, shapes: [] }
        }
        feed = <HomeFeed settings={settings} load={loadFeed} />
      }
    }
  }
  if (settings && (selectable || draft)) feed = <FeedPreview settings={settings} />

  // The home page is the store's own design (components/visitor/home): it keeps its look on phones.
  return (
    <div className="bg-surface" data-site-design>
      {body}
      {feed}
      <ReviewCouponPopup />
    </div>
  )
}
