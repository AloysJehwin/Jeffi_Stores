import ReviewCouponPopup from '@/components/visitor/ReviewCouponPopup'
import HomeSections, { sectionNodes } from '@/components/visitor/home/HomeSections'
import { buildHomeModel, homeSections } from '@/lib/catalog/homepage-model'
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
  let body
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
    }
  }

  return (
    <div className="bg-surface">
      {body}
      <ReviewCouponPopup />
    </div>
  )
}
