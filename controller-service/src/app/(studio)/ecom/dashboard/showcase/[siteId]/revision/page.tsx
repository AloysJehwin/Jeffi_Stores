import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import type { PageDoc, ThemeTokens } from '@jeffi/site-blocks'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { getOwnedShowcase } from '@/lib/showcase/store'
import { readyRevision, revisedSite } from '@controller/lib/showcase-builder/revisions'
import { drawShowcase } from '@controller/lib/showcase-custom/drawn'
import { customPreview, previewWhich } from '@controller/lib/showcase-custom/preview'

export const dynamic = 'force-dynamic'
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('controller.ecom.showcaseRevision')
  return { title: t('previewTitle'), robots: { index: false, follow: false } }
}

// The new version of a Showcase made from a redesign asked for on an outreach call (showcase-builder/revisions.ts),
// as the live page would draw it: its page and look over the site's details and content with the version's changes,
// the lead form inert. Only the site's owner, from the dashboard's Preview; nothing here changes the site.
// ?design=custom draws the site's custom design instead (showcase-custom/preview.ts): an opening, the design or the
// page it replaces; frame=1 leaves the banner out where the owner's page shows it small.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Query = { design?: string; opening?: string; old?: string; frame?: string }

export default async function ShowcaseRevisionPreview({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<Query> }) {
  const [{ siteId }, q] = await Promise.all([params, searchParams])
  const h = await headers()
  const owner = await resolveOwnerSession((await cookies()).get(OWNER_COOKIE)?.value, {
    userAgent: h.get('user-agent'),
    acceptLanguage: h.get('accept-language'),
    uaPlatform: h.get('sec-ch-ua-platform'),
  } as any).catch(() => null)
  const site = owner && UUID_RE.test(siteId) ? await getOwnedShowcase(siteId, owner.id) : null
  if (!site) notFound()
  const shown = q.design === 'custom' ? await customShown(site, q) : await revisionShown(site)
  if (!shown) notFound()
  return drawShowcase(shown, site.theme)
}

type Site = NonNullable<Awaited<ReturnType<typeof getOwnedShowcase>>>
type Shown = { page: PageDoc; theme: ThemeTokens | null | undefined; revised: ReturnType<typeof revisedSite>; banner: string | null }

async function revisionShown(site: Site): Promise<Shown | null> {
  const rev = await readyRevision(site.id)
  if (!rev?.page) return null
  const t = await getTranslations('controller.ecom.showcaseRevision')
  return { page: rev.page, theme: rev.theme, revised: revisedSite(site, rev), banner: t('previewBanner') }
}

// i18n-keys: controller.ecom.showcaseCustom.preview.*
async function customShown(site: Site, q: Query): Promise<Shown | null> {
  const which = previewWhich(q)
  const p = await customPreview(site, which)
  if (!p) return null
  const t = await getTranslations('controller.ecom.showcaseCustom.preview')
  const banner = q.frame === '1' ? null : p.kind === 'opening' ? t('opening', { n: (which.opening ?? 0) + 1 }) : t(p.kind)
  return { page: p.page, theme: p.theme, revised: { business: p.business, content: p.content }, banner }
}
