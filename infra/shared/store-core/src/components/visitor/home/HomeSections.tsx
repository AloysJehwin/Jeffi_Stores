import { Fragment, Suspense, type ReactNode } from 'react'
import SectionRenderer from '@/components/visitor/home/SectionRenderer'
import Reveal from '@/components/visitor/home/Reveal'
import { groupRows, type HomepageSection } from '@/lib/catalog/homepage-sections'
import type { SectionData, SectionLoader } from '@/lib/catalog/homepage-model'
import type { CompiledSection } from '@/lib/site/code/compile'
import { SectionSkeleton } from '@/components/visitor/skeletons/sections'
import CodeSectionSkeleton from '@/components/visitor/site/code/CodeSectionSkeleton'
import { HALF_CELL, HALF_ROW } from './layout-classes'
import SectionBoundary from './SectionBoundary'
import { LazySection, LazySections, type LoadSections } from './LazySectionClient'
import SitePreviewBridge from './SitePreviewBridge'
import SiteEditorGate from '@/components/visitor/site/editor/SiteEditorGate'

export { HALF_CELL, HALF_ROW }

const noReveal = (type: HomepageSection['type']) => type === 'hero' || type === 'motion_hero'

// The most sections one scroll-loader call draws; the browser asks for fewer (LAZY_BATCH_MAX).
const MAX_LAZY_IDS = 12

type RendererProps = Omit<Parameters<typeof SectionRenderer>[0], 'data'>

/** A section that loads its own data; one that fails to load draws nothing. */
async function LoadedSection({ load, ...props }: RendererProps & { load: Promise<SectionData> }) {
  const data = await load.catch(err => {
    console.error('[home] section data failed', props.section.type, err)
    return null
  })
  return data ? <SectionRenderer {...props} data={data} /> : null
}

/** What a section shows until it is in: its own skeleton, shaped like it. */
function Placeholder({ section, rowIndex }: { section: HomepageSection; rowIndex: number }) {
  if (section.type === ('code_section' as HomepageSection['type']))
    return <CodeSectionSkeleton section={(section.config as { compiled?: CompiledSection | null } | null)?.compiled} page="home" />
  return <SectionSkeleton type={section.type} rowIndex={rowIndex} />
}

/** Each section's place among the page's product rows (they alternate styles), in the order the rows draw. */
function rowIndexes(sections: HomepageSection[]): Map<string, number> {
  const out = new Map<string, number>()
  let n = 0
  for (const s of groupRows(sections).flat()) out.set(s.id, s.type === 'product_row' ? n++ : n)
  return out
}

/**
 * The sections `ids` names, each loading its own data, for a page's scroll loader (a server action). The ids come
 * from the browser: only the page's own sections are drawn, at most MAX_LAZY_IDS, and an unknown id is left out.
 */
export function sectionNodes(
  ids: unknown,
  { sections, load, portal }: { sections: HomepageSection[]; load: SectionLoader; portal?: 'storefront' | 'business' }
): Record<string, ReactNode> {
  const wanted = new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string').slice(0, MAX_LAZY_IDS) : [])
  const rows = rowIndexes(sections)
  const out: Record<string, ReactNode> = {}
  for (const section of sections)
    if (wanted.has(section.id))
      out[section.id] = <LoadedSection section={section} rowIndex={rows.get(section.id) ?? 0} portal={portal} preview={false} load={load([section])} />
  return out
}

/**
 * A page's sections as rows: one full-width section, or a left + right pair side by side on lg+.
 * With `data`, everything was loaded up front. With `load`, each section loads its own: the first `eager` rows render
 * with the page and every other section streams in behind its skeleton. With `loadSections` too (a server action
 * that calls sectionNodes), those others load only when the visitor scrolls near them.
 */
export default function HomeSections({
  sections,
  data,
  load,
  loadSections,
  eager = 1,
  portal,
  selectable = false,
}: {
  sections: HomepageSection[]
  data?: SectionData
  load?: SectionLoader
  loadSections?: LoadSections
  eager?: number
  portal?: 'storefront' | 'business'
  /** Site Builder canvas: each section is a selectable block. */
  selectable?: boolean
}) {
  const rows = groupRows(sections)
  const blocking = new Set(rows.slice(0, eager).flat().map(s => s.id))
  const rowIndex = rowIndexes(sections)
  let seen = 0
  const draw = (section: HomepageSection) => {
    const props = { section, rowIndex: rowIndex.get(section.id) ?? 0, portal, preview: selectable }
    if (!load) return <SectionRenderer {...props} data={data!} />
    const placeholder = <Placeholder section={section} rowIndex={props.rowIndex} />
    if (loadSections && !blocking.has(section.id))
      return (
        <LazySection id={section.id} type={section.type}>
          {placeholder}
        </LazySection>
      )
    const loaded = <LoadedSection {...props} load={load([section])} />
    return <SectionBoundary type={section.type}>{blocking.has(section.id) ? loaded : <Suspense fallback={placeholder}>{loaded}</Suspense>}</SectionBoundary>
  }
  const render = (section: HomepageSection) => {
    const node = draw(section)
    const i = seen++
    const shown = noReveal(section.type) ? (
      <Fragment key={section.id}>{node}</Fragment>
    ) : (
      <Reveal key={section.id} disabled={i <= 1 || selectable}>
        {node}
      </Reveal>
    )
    return selectable ? (
      <div key={section.id} data-block-id={section.id}>
        {shown}
      </div>
    ) : (
      shown
    )
  }
  const body = rows.map(row =>
    row.length === 2 ? (
      <div key={row[0].id} className={HALF_ROW}>
        {row.map(section => (
          <div key={section.id} className={HALF_CELL}>
            {render(section)}
          </div>
        ))}
      </div>
    ) : (
      render(row[0])
    )
  )
  return (
    <>
      {selectable && <SitePreviewBridge />}
      {selectable && <SiteEditorGate />}
      {loadSections ? <LazySections load={loadSections}>{body}</LazySections> : body}
    </>
  )
}
