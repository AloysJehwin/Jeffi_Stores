import ReviewCouponPopup from '@/components/visitor/ReviewCouponPopup'
import HomeSections, { sectionNodes } from '@/components/visitor/home/HomeSections'
import HomeFeedClient from '@/components/visitor/home/feed/HomeFeedClient'
import { feedBatch } from '@/components/visitor/home/feed/feed-batch'
import { buildHomeModel, homeSections } from '@/lib/catalog/homepage-model'
import { isCrawler } from '@/lib/catalog/web-surface'
import { getStorefrontContent } from '@/lib/catalog/site-controls'
import { previewRows } from '@/lib/site/preview'

export const revalidate = 120

export default async function HomePage({ searchParams }: { searchParams: Promise<{ layout?: string; preview?: string }> }) {
  const params = await searchParams
  // Admin preview: a signed token names the draft to render (a homepage draft, or a Site Builder draft whose blocks the
  // editor's canvas selects). Same model the app reads from GET /api/home; phones get the mobile web layout.
  const { surface, draft, selectable } = await previewRows(params.preview, params.layout)
  // The editor's canvas gets every block at once. Crawlers and previews get the first row with the page and the rest
  // streamed into the same response; visitors get the first row and the rest as they scroll near it.
  // Visitors only: after the store's sections, the endless feed (an owner setting).
  let body
  let feed = null
  if (selectable) {
    const { sections, data } = await buildHomeModel({ surface, draft })
    body = <HomeSections sections={sections} data={data} selectable />
  } else {
    const { sections, load } = await homeSections({ surface, draft })
    if (draft || (await isCrawler())) body = <HomeSections sections={sections} load={load} />
    else {
      async function loadSections(ids: string[]) {
        'use server'
        return sectionNodes(ids, await homeSections({ surface }))
      }
      body = <HomeSections sections={sections} load={load} loadSections={loadSections} />
      if ((await getStorefrontContent()).homeFeedEnabled) {
        async function loadFeed(cursor: unknown) {
          'use server'
          return feedBatch(cursor)
        }
        feed = <HomeFeedClient load={loadFeed} />
      }
    }
  }

  return (
    <div className="bg-surface">
      {body}
      {feed}
      <ReviewCouponPopup />
    </div>
  )
}
