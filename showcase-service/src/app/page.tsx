import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { cssVarsRule, googleFontsHref, normalizeDoc, normalizeTheme, themeCssVars } from '@jeffi/site-blocks'
import PhotoCredits from '@/components/visitor/site/PhotoCredits'
import { pageCredits } from '@/lib/ai/stock-credits'
import { contentCredits } from '@/lib/showcase/views'
import { isCrawler } from '@/lib/catalog/web-surface'
import { runWithSiteData } from '@/lib/site/data'
import { showcaseSiteData } from '@/lib/showcase/site-data'
import { currentSite, liveView, siteOrigin } from '@showcase/lib/site'
import { localBusinessJsonLd, siteMetadata } from '@showcase/lib/seo'
import { multilingualFor } from '@showcase/lib/multilingual'
import { poweredByHref } from '@/lib/branding/powered-by'
import { brandContrastCss } from '@/lib/a11y/brand-css'
import MultilingualFooter from './MultilingualFooter'
import Paused from './Paused'
import SiteSections, { PHONE_FIELDS_CSS, siteSectionNodes } from './SiteSections'
import Tracker from './Tracker'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const [site, t] = await Promise.all([currentSite().catch(() => null), getTranslations('showcase')])
  if (!site || site.status === 'draft') return { title: t('notFound.metaTitle'), robots: { index: false, follow: false } }
  return siteMetadata(site, await siteOrigin(), t)
}

// A no-script form post comes back here with ?lead=sent, or ?lead=error&why=… (api/leads answers it with a redirect).
// Only these fixed texts show: the query never puts its own words on the page.
const WHY = ['name', 'phone', 'email', 'message', 'contact', 'limit']

function LeadNotice({ state, why }: { state?: string; why?: string }) {
  const t = useTranslations('showcase')
  if (state !== 'sent' && state !== 'error') return null
  // i18n-keys: showcase.leadNotice.why.*
  const reason = t(`leadNotice.why.${typeof why === 'string' && WHY.includes(why) ? why : 'other'}`)
  return (
    <div role="status" className={`px-4 py-3 text-center text-sm font-medium ${state === 'sent' ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
      {state === 'sent' ? t('leadNotice.sent') : t('leadNotice.failed', { reason })}
    </div>
  )
}

export default async function ShowcasePage({ searchParams }: { searchParams: Promise<{ lead?: string; why?: string }> }) {
  const original = await currentSite()
  if (!original || original.status === 'draft') notFound()
  if (original.status === 'paused' || original.workspaceSuspended) return <Paused site={original} />
  if (!original.page) notFound()
  // The Multilingual add-on (paid): the page's own words in the visitor's language, and a footer to change it.
  const ml = await multilingualFor(original)
  const site = ml.translated ? { ...original, ...ml.translated, page: ml.translated.page ?? original.page } : original

  const { lead, why } = await searchParams
  const origin = await siteOrigin()
  const theme = normalizeTheme(site.theme)
  const data = showcaseSiteData(liveView(site))
  const css = `${cssVarsRule('.showcase-site.showcase-site', themeCssVars(theme))}${brandContrastCss(theme, '.showcase-site.showcase-site')}.showcase-site{font-family:var(--font-body),var(--font-script,system-ui),system-ui,sans-serif;background:var(--color-surface);color:var(--color-foreground);min-height:100vh}${PHONE_FIELDS_CSS}`
  const doc = normalizeDoc(site.page)
  // Crawlers get every section in the HTML; visitors the first, and the rest as they scroll near them.
  async function loadSections(ids: string[]) {
    'use server'
    const current = await currentSite()
    if (!current?.page || current.status === 'draft' || current.status === 'paused' || current.workspaceSuspended) return {}
    const translated = (await multilingualFor(current)).translated
    const live = translated ? { ...current, ...translated, page: translated.page ?? current.page } : current
    const liveData = showcaseSiteData(liveView(live))
    return runWithSiteData(liveData, () => siteSectionNodes(ids, normalizeDoc(live.page), liveData))
  }
  // The "Made with Jeffi Commerce" line, in the language the page is shown in; every published site carries it.
  const tShowcase = await getTranslations({ locale: ml.locale, namespace: 'showcase' })
  const poweredBy = {
    href: poweredByHref({ surface: 'showcase', slug: site.slug, locale: ml.locale }),
    text: tShowcase('poweredBy'),
  }
  const skipLabel = (await getTranslations({ locale: ml.locale, namespace: 'storefront.chrome' }))('skipToContent')
  const load = (await isCrawler()) ? undefined : loadSections
  const body = await runWithSiteData(data, async () => <SiteSections doc={doc} data={data} load={load} />)

  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href={googleFontsHref(theme)} />
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: localBusinessJsonLd(site, origin) }} />
      <div className="showcase-site">
        <a href="#main-content" className="skip-link">{skipLabel}</a>
        <LeadNotice state={lead} why={why} />
        <main id="main-content" tabIndex={-1}>{body}</main>
        <PhotoCredits credits={[...contentCredits(site.content), ...pageCredits(site.page)]} className="px-4 py-4 text-center text-xs text-foreground-muted" />
        <p className="px-4 pb-2 text-center text-xs">
          <a href="/accessibility" className="inline-flex min-h-11 items-center text-foreground-secondary underline underline-offset-2">
            {tShowcase('accessibility.link')}
          </a>
        </p>
        {ml.active ? (
          <MultilingualFooter name={site.business.name} poweredBy={poweredBy} />
        ) : (
          <p className="px-4 pb-4 text-center text-xs text-foreground-muted opacity-70" style={{ fontFamily: 'var(--font-body), system-ui, sans-serif' }}>
            <a href={poweredBy.href} target="_blank" rel="nofollow noopener" className="inline-flex min-h-11 items-center">
              {poweredBy.text}
            </a>
          </p>
        )}
      </div>
      <Tracker />
    </>
  )
}
