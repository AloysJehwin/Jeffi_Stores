import { cache } from 'react'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { asLocale, localeDir } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { cssVarsRule, googleFontsHref, isPageKey, themeCssVars, topBlocks, type PageDoc } from '@jeffi/site-blocks'
import CodeSection, { GUARD_CSS } from '@/components/visitor/site/code/CodeSection'
import PhotoCredits from '@/components/visitor/site/PhotoCredits'
import { StorePreviewConfig } from '@/contexts/StoreConfigContext'
import { previewRegion } from '@/lib/i18n/store-formatters'
import { CARD_KEY, cardOf } from '@/lib/site/card'
import type { CompiledSection } from '@/lib/site/code/compile'
import { moneyFormat, runWithSiteData, sampleSiteData, type SampleCatalog, type SiteData } from '@/lib/site/data'
import { ecomOrigin } from '@controller/lib/ecom/seo'
import { signupRegion } from '@controller/lib/region/tenant-region'
import { pageGoods, previewPages } from '@controller/lib/store-preview/design'
import { lookTheme } from '@controller/lib/store-preview/look'
import { PICTURE_SIZE, previewPath } from '@controller/lib/store-preview/model'
import { previewPageOf, type PreviewPage } from '@controller/lib/store-preview/pages'
import { previewByToken } from '@controller/lib/store-preview/store'
import PreviewBar from '../PreviewBar'

// A store preview (/store-preview/<token> on the ecom host): the shop's name, colours and products in a ready-made
// design, drawn like the studio's own preview. Open to whoever has the link; search engines never list it.

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ token: string; path?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }

const load = cache((token: string) => previewByToken(token))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params
  const p = await load(token)
  // `referrer`: the link is the key, so no other site gets to see it.
  const hidden: Metadata = { robots: { index: false, follow: false }, referrer: 'same-origin' }
  if (!p) return { ...hidden, title: (await getTranslations('controller.ecom.storePreview'))('goneTitle') }
  const say = await getTranslator(p.language, 'controller.ecom.storePreview')
  const description = say('share', { name: p.name })
  const picture = { url: `${await ecomOrigin()}${previewPath(token)}/picture?v=${p.revision}${p.filling ? 'f' : ''}`, ...PICTURE_SIZE, alt: p.name }
  return {
    ...hidden,
    title: p.name,
    description,
    openGraph: { type: 'website', title: p.name, description, images: [picture] },
    twitter: { card: 'summary_large_image', title: p.name, description, images: [picture] },
  }
}

function Sections({ doc, page, data, lead = false }: { doc?: PageDoc; page: string; data: SiteData; lead?: boolean }) {
  if (!doc) return null
  return (
    <>
      {topBlocks(doc).map((b, i) => {
        const compiled = b.props.compiled as CompiledSection | undefined
        if (b.type !== 'code_section' || !compiled || b.visibility?.hidden) return null
        const first = lead && i === 0
        return <CodeSection key={b.id} section={compiled} id={b.id} page={isPageKey(page) ? page : null} data={data} priority={first} always={first} guard={false} />
      })}
    </>
  )
}

async function Gone() {
  const t = await getTranslations('controller.ecom.storePreview')
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-surface px-4 text-center">
      <div className="max-w-md space-y-4 break-words">
        <h1 className="text-2xl font-bold text-foreground">{t('goneTitle')}</h1>
        <p className="text-foreground-secondary">{t('goneBody')}</p>
        {/* A full page load: ecom's pages have a layout of their own. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="control-md bg-foreground font-semibold text-surface hover:opacity-90">
          {t('goneLink')}
        </a>
      </div>
    </main>
  )
}

const text = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '')

/** Where the phone menu leads: the preview's own pages, with the shelves in between. */
async function menuOf(catalog: SampleCatalog) {
  const t = await getTranslations('storefront.chrome.nav')
  return [
    { path: '/', label: t('home') },
    { path: '/products', label: t('products') },
    ...catalog.categories.map(c => ({ path: `/categories/${c.slug}`, label: c.name })),
    { path: '/about', label: t('about') },
    { path: '/contact', label: t('contact') },
  ]
}

export default async function StorePreviewPage({ params, searchParams }: Props) {
  const { token, path = [] } = await params
  const p = await load(token)
  const look = p && lookTheme(p.look)
  if (!p || !look) return <Gone />

  const query = await searchParams
  const at: PreviewPage | null = previewPageOf(`/${path.join('/')}`, new URLSearchParams({ category: text(query.category), search: text(query.search) || text(query.q) }))
  if (!at) redirect(previewPath(token))
  const goods = pageGoods(p.catalog, at)
  if (!goods) redirect(`${previewPath(token)}/products`)
  const region = signupRegion({ country: p.country })
  previewRegion(region)
  const pages = await previewPages(p, at.page, region.isIndia)
  if (!pages) return <Gone />

  const format = moneyFormat(region.currency)
  const card = cardOf(pages[CARD_KEY])
  const source = (catalog: SampleCatalog): SiteData => ({ ...sampleSiteData(catalog, format, region.isIndia), card })
  const whole = source(p.catalog)
  const own = goods === p.catalog ? whole : source(goods)
  const body = await runWithSiteData(whole, async () => (
    <>
      <Sections doc={pages['store:announcement']} page="announcement" data={whole} />
      <Sections doc={pages['store:header']} page="header" data={whole} />
      <main>
        <Sections doc={pages[`store:${at.page}`]} page={at.page} data={own} lead />
      </main>
      <Sections doc={pages['store:footer']} page="footer" data={whole} />
    </>
  ))
  // The padding keeps the end of the page clear of the bar.
  const css = `html{overflow-x:hidden}
${GUARD_CSS}
${cssVarsRule('.studio-preview.studio-preview', themeCssVars(look.theme))}
.studio-preview{max-width:100%;overflow-x:clip;font-family:var(--font-body),system-ui,sans-serif;background:var(--color-surface);color:var(--color-foreground);min-height:100vh;padding-bottom:9rem}
@media(min-width:768px){.studio-preview{padding-bottom:5rem}}`

  // The bar speaks the shop's language, whoever looks; the design is in English.
  const say = await getTranslator(p.language, 'controller.ecom.storePreview')
  const lang = asLocale(p.language)
  return (
    <>
      <link rel="stylesheet" href={googleFontsHref(look.theme)} />
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className="studio-preview">
        <div data-preview-page="">{region.isIndia ? body : <StorePreviewConfig region={region}>{body}</StorePreviewConfig>}</div>
        <PhotoCredits credits={p.catalog.products.map(x => x.imageCredit)} className="break-words px-4 py-3 text-center text-xs text-foreground-muted" />
      </div>
      <PreviewBar
        token={token}
        name={p.name}
        lang={lang}
        dir={localeDir(lang)}
        menu={await menuOf(p.catalog)}
        filling={p.filling}
        words={{
          about: say(p.ownProducts ? 'aboutOwn' : 'about', { name: p.name }),
          take: say('take'),
          later: say('later'),
          remove: say('remove'),
          removeTitle: say('removeTitle'),
          removeBody: say(p.knowsShop ? 'removeBody' : 'removeOnly'),
          keep: say('keep'),
          failed: say('failed'),
          openMenu: (await getTranslations('storefront.chrome.header'))('openMenu'),
        }}
      />
    </>
  )
}
