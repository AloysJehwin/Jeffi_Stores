import type { Metadata } from 'next'
import { cache } from 'react'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { after } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { cssVarsRule, googleFontsHref, normalizeDoc, normalizeTheme, themeCssVars } from '@jeffi/site-blocks'
import PhotoCredits from '@/components/visitor/site/PhotoCredits'
import { pageCredits } from '@/lib/ai/stock-credits'
import { contentCredits } from '@/lib/showcase/views'
import { runWithSiteData } from '@/lib/site/data'
import { showcaseSiteData } from '@/lib/showcase/site-data'
import { SHOWCASE_OWNER_HOME } from '@/lib/showcase/host'
import { requestHost, siteOrigin } from '@showcase/lib/site'
import { previewMetadata } from '@showcase/lib/seo'
import { loadPreview, previewState, servedLive } from '@showcase/lib/preview'
import { recordPreviewOpened } from '@showcase/lib/preview-opened'
import SiteSections, { PHONE_FIELDS_CSS } from '../SiteSections'
import PreviewClient from './PreviewClient'

export const dynamic = 'force-dynamic'

// The no-login preview link (/preview?t=<token>) on the site's own host: the site's current page, a draft too,
// refreshed live (PreviewClient). Forms are inert; an opened link counts once a day for its lead (preview-opened.ts),
// and nothing else is tracked. Once the link has run out, the live site
// when there is one, else a note. Never indexed, never cached, no referrer (the token is in the address).

type Props = { searchParams: Promise<{ t?: string | string[] }> }

const tokenOf = (t: string | string[] | undefined) => (typeof t === 'string' ? t : undefined)

// One lookup per render: the page and its metadata share it.
const previewFor = cache(loadPreview)

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const token = tokenOf((await searchParams).t)
  const p = await previewFor(token, await requestHost())
  const base: Metadata = { robots: { index: false, follow: false, nocache: true }, referrer: 'no-referrer' }
  const t = await getTranslations('showcase')
  if (p.kind !== 'ok' || !token || !p.site.business.name?.trim()) return { title: t('preview.metaTitle'), ...base }
  return previewMetadata(p.site, token, await siteOrigin(), t)
}

function Note({ title, body }: { title: string; body: string }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{title}</h1>
      <p className="max-w-md text-foreground-secondary">{body}</p>
    </main>
  )
}

export default async function PreviewPage({ searchParams }: Props) {
  const token = tokenOf((await searchParams).t)
  const p = await previewFor(token, await requestHost())
  if (p.kind === 'invalid' || !token) notFound()
  if (p.kind === 'expired') {
    if (servedLive(p.site)) redirect(SHOWCASE_OWNER_HOME)
    const t = await getTranslations('showcase')
    return <Note title={t('preview.expiredTitle')} body={t('preview.expiredBody')} />
  }

  const { site } = p
  const ua = (await headers()).get('user-agent')
  after(() => recordPreviewOpened(site.id, ua).catch(e => console.warn('[showcase-preview] open not recorded', e?.message || e)))
  const live = <PreviewClient token={token} state={previewState(site, p.expiresAt)} />
  if (!site.page) {
    const t = await getTranslations('showcase')
    return (
      <>
        {live}
        <Note title={t('preview.buildingTitle')} body={t('preview.buildingBody')} />
      </>
    )
  }

  const theme = normalizeTheme(site.theme)
  const data = showcaseSiteData({ business: site.business, content: site.content, leadEndpoint: null, country: site.country ?? null })
  const css = `${cssVarsRule('.showcase-site.showcase-site', themeCssVars(theme))}.showcase-site{font-family:var(--font-body),var(--font-script,system-ui),system-ui,sans-serif;background:var(--color-surface);color:var(--color-foreground);min-height:100vh}${PHONE_FIELDS_CSS}`
  const doc = normalizeDoc(site.page)
  const body = await runWithSiteData(data, async () => <SiteSections doc={doc} data={data} />)

  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href={googleFontsHref(theme)} />
      <style dangerouslySetInnerHTML={{ __html: css }} />
      {live}
      <div className="showcase-site">
        <main>{body}</main>
        <PhotoCredits credits={[...contentCredits(site.content), ...pageCredits(site.page)]} className="px-4 py-4 text-center text-xs text-foreground-muted" />
      </div>
    </>
  )
}
