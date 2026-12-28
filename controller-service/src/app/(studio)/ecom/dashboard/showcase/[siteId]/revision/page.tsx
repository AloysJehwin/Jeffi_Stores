import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { cssVarsRule, googleFontsHref, normalizeTheme, themeCssVars, topBlocks, type PageDoc, type ThemeTokens } from '@jeffi/site-blocks'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import type { CompiledSection } from '@/lib/site/code/compile'
import CodeSection, { planSections } from '@/components/visitor/site/code/CodeSection'
import PhotoCredits from '@/components/visitor/site/PhotoCredits'
import { pageCredits } from '@/lib/ai/stock-credits'
import { contentCredits } from '@/lib/showcase/views'
import { runWithSiteData } from '@/lib/site/data'
import { showcaseSiteData } from '@/lib/showcase/site-data'
import { getOwnedShowcase } from '@/lib/showcase/store'
import { previewView } from '@controller/lib/showcase-builder/site'
import { readyRevision, revisedSite } from '@controller/lib/showcase-builder/revisions'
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
  const { page, revised, banner } = shown
  const data = showcaseSiteData(previewView(revised))
  const theme = normalizeTheme(shown.theme ?? site.theme ?? null)
  const css = `${cssVarsRule('.studio-preview.studio-preview', themeCssVars(theme))}
.studio-preview{font-family:var(--font-body),system-ui,sans-serif;background:var(--color-surface);color:var(--color-foreground);min-height:100vh}
html{scroll-behavior:smooth}`

  const blocks = topBlocks(page).filter(b => b.type === 'code_section' && b.props.compiled && !b.visibility?.hidden)
  // As the live page draws them (showcase-service): header and opening always, links only to sections that draw.
  const plan = await planSections(blocks.map(b => b.props.compiled as CompiledSection), data)
  const body = await runWithSiteData(data, async () => (
    <main>
      {blocks.map((b, i) => (
        <CodeSection key={b.id} section={b.props.compiled as CompiledSection} id={b.id} page="showcase" data={data} priority={i === 0} always={plan.always[i]} anchors={plan.anchors} />
      ))}
    </main>
  ))

  return (
    <>
      <link rel="stylesheet" href={googleFontsHref(theme)} />
      <style dangerouslySetInnerHTML={{ __html: css }} />
      {banner && (
        <div role="status" className="sticky top-0 z-50 px-4 py-2 text-center text-sm" style={{ background: '#1c1917', color: '#fafaf9' }}>
          {banner}
        </div>
      )}
      <div className="studio-preview">
        {body}
        <PhotoCredits credits={[...contentCredits(revised.content), ...pageCredits(page)]} className="px-4 py-4 text-center text-xs text-foreground-muted" />
      </div>
    </>
  )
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
