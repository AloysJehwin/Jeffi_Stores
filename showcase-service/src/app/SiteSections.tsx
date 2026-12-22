import type { ReactNode } from 'react'
import { blockVisible, topBlocks, type PageDoc } from '@jeffi/site-blocks'
import CodeSection, { planSections } from '@/components/visitor/site/code/CodeSection'
import CodeSectionSkeleton from '@/components/visitor/site/code/CodeSectionSkeleton'
import { LazySection, LazySections, type LoadSections } from '@/components/visitor/home/LazySectionClient'
import type { CompiledSection } from '@/lib/site/code/compile'
import type { SiteData } from '@/lib/site/data'

// The most blocks one scroll-loader call draws; the browser asks for fewer.
const MAX_LAZY_IDS = 12

// 16px fields on phones so iOS Safari doesn't zoom into a lead form (text-base is under 16px there); the storefront's
// [data-storefront] rule in globals.css does the same for store pages.
export const PHONE_FIELDS_CSS =
  "@media (max-width:639px){.showcase-site :is(input:not([type='checkbox'],[type='radio'],[type='range'],[type='file'],[type='color'],[type='button'],[type='submit'],[type='reset'],[type='image']),select,textarea){font-size:16px}}"

async function drawable(doc: PageDoc, data: SiteData) {
  const now = Date.now()
  const blocks = topBlocks(doc).filter(b => b.type === 'code_section' && b.props.compiled && blockVisible(b, now))
  const plan = await planSections(blocks.map(b => b.props.compiled as CompiledSection), data)
  return { blocks, plan }
}

/**
 * The page's code sections in order, as the studio preview draws them; the first is the LCP section. The header and
 * the opening always draw, and links to a section that draws nothing are left out (planSections). With `load` (a
 * server action that calls siteSectionNodes) only the first draws with the page; the others behind their skeletons
 * until the visitor scrolls near them.
 */
export default async function SiteSections({ doc, data, load }: { doc: PageDoc; data: SiteData; load?: LoadSections }) {
  const { blocks, plan } = await drawable(doc, data)
  const body = blocks.map((b, i) => {
    const section = b.props.compiled as CompiledSection
    if (load && i > 0)
      return (
        <LazySection key={b.id} id={b.id} type="code_section">
          <CodeSectionSkeleton section={section} page="showcase" />
        </LazySection>
      )
    return <CodeSection key={b.id} section={section} id={b.id} page="showcase" data={data} priority={i === 0} always={plan.always[i]} anchors={plan.anchors} />
  })
  return load ? <LazySections load={load}>{body}</LazySections> : <>{body}</>
}

/** The blocks `ids` names, drawn as SiteSections draws them. The ids come from the browser: unknown ones are left out. */
export async function siteSectionNodes(ids: unknown, doc: PageDoc, data: SiteData): Promise<Record<string, ReactNode>> {
  const wanted = new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string').slice(0, MAX_LAZY_IDS) : [])
  const { blocks, plan } = await drawable(doc, data)
  const out: Record<string, ReactNode> = {}
  blocks.forEach((b, i) => {
    if (wanted.has(b.id))
      out[b.id] = <CodeSection section={b.props.compiled as CompiledSection} id={b.id} page="showcase" data={data} priority={false} always={plan.always[i]} anchors={plan.anchors} />
  })
  return out
}
