import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getShowcaseById } from '@/lib/showcase/store'
import { drawShowcase } from '@controller/lib/showcase-custom/drawn'
import { previewTokenOk } from '@controller/lib/showcase-custom/look'
import { customPreview } from '@controller/lib/showcase-custom/preview'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: false } }

// A site's custom design as it is saved, for the look check's camera (showcase-custom/look.ts): ecom.<domain>/look/<id>,
// no session but a token of a few minutes for this one site, and nothing else of the site or its owner.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function ShowcaseLook({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ t?: string | string[] }> }) {
  const [{ siteId }, q] = await Promise.all([params, searchParams])
  const token = typeof q.t === 'string' ? q.t : undefined
  const site = UUID_RE.test(siteId) && previewTokenOk(token, siteId) ? await getShowcaseById(siteId) : null
  if (!site) notFound()
  const p = await customPreview(site, {})
  if (!p || p.kind !== 'new') notFound()
  return drawShowcase({ page: p.page, theme: p.theme, revised: { business: p.business, content: p.content }, banner: null }, site.theme)
}
