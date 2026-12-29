import { cache } from 'react'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { DEFAULT_LOCALE, asLocale, createFormatters, localeDir } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { cssVarsRule, isPageKey, themeCssVars, topBlocks, type PageDoc } from '@jeffi/site-blocks'
import { LocaleRoutingProvider } from '@/components/i18n/LocaleRouting'
import CodeSection, { GUARD_CSS } from '@/components/visitor/site/code/CodeSection'
import PhotoCredits from '@/components/visitor/site/PhotoCredits'
import { StorePreviewConfig } from '@/contexts/StoreConfigContext'
import { previewRegion } from '@/lib/i18n/store-formatters'
import { CARD_KEY, cardOf } from '@/lib/site/card'
import type { CompiledSection } from '@/lib/site/code/compile'
import { moneyFormat, runWithSiteData, sampleSiteData, type SampleCatalog, type SiteData } from '@/lib/site/data'
import { selfHostedFontsHref } from '@/lib/site/self-hosted-fonts'
import { ecomOrigin } from '@controller/lib/ecom/seo'
import { signupRegion } from '@controller/lib/region/tenant-region'
import { OPENING, pageGoods, previewPages } from '@controller/lib/store-preview/design'
import { lookTheme } from '@controller/lib/store-preview/look'
import { PICTURE_SIZE, previewPath } from '@controller/lib/store-preview/model'
import { previewPageOf, type MenuLink, type PreviewPage } from '@controller/lib/store-preview/pages'
import { previewByToken } from '@controller/lib/store-preview/store'
import Opening, { Shelf } from '../Opening'
import PreviewBar from '../PreviewBar'

// A store preview (/store-preview/<token> on the ecom host): the shop's name, colours and products in a ready-made
// design, drawn like the studio's own preview. Open to whoever has the link; search engines never list it.

export const dynamic = 'force-dynamic'

/** Products on the shelf at the end of a home page that has none of its own. */
const SHELF = 8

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

/** The header's menu, and the longer one behind a phone's menu button: every shelf by name. */
async function menusOf(catalog: SampleCatalog): Promise<{ short: MenuLink[]; long: MenuLink[] }> {
  const t = await getTranslations('storefront.chrome.nav')
  const start = [{ href: '/', label: t('home') }, { href: '/products', label: t('products') }]
  return { short: [...start, { href: '/categories', label: t('categories') }], long: [...start, ...catalog.categories.map(c => ({ href: `/categories/${c.slug}`, label: c.name }))] }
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
  const menus = await menusOf(p.catalog)
  const pages = await previewPages(p, at.page, menus.short, region.isIndia)
  if (!pages) return <Gone />

  const format = moneyFormat(region.currency)
  const card = cardOf(pages[CARD_KEY])
  const source = (catalog: SampleCatalog): SiteData => ({ ...sampleSiteData(catalog, format, region.isIndia), card })
  const whole = source(p.catalog)
  const own = goods === p.catalog ? whole : source(goods)
  const home = at.page === 'home'
  const others = Math.min(p.catalog.products.length - OPENING, SHELF)
  const first = home ? await whole.products({ sort: 'new', limit: OPENING }) : []
  const rest = home && look.style === 'minimalist' && others > 0 ? await own.products({ sort: 'new', limit: others }) : []
  const everything = await getTranslations('storefront.siteTaxonomy')
  const more = await getTranslations('storefront.home.feed')
  const body = await runWithSiteData(whole, async () => (
    <>
      <Sections doc={pages['store:header']} page="header" data={whole} />
      <main>
        {home && <Opening style={look.style} name={p.name} town={p.city} products={first} all={everything('allProducts')} />}
        <Sections doc={pages[`store:${at.page}`]} page={at.page} data={own} lead={!home} />
        <Shelf title={more('label')} products={rest} card={card} data={own} />
      </main>
      <Sections doc={pages['store:footer']} page="footer" data={whole} />
    </>
  ))
  // The padding keeps the end of the page clear of the bar, on a phone with two lines of words above its buttons.
  const css = `html{overflow-x:hidden}
${GUARD_CSS}
${cssVarsRule('.studio-preview.studio-preview', themeCssVars(look.theme))}
.studio-preview{max-width:100%;overflow-x:clip;font-family:var(--font-body),system-ui,sans-serif;background:var(--color-surface);color:var(--color-foreground);min-height:100vh;padding-bottom:6.5rem}
@media(min-width:768px){.studio-preview{padding-bottom:4rem}}`

  // The bar speaks the shop's language, whoever looks; the design is in English.
  const lang = asLocale(p.language)
  const say = await getTranslator(lang, 'controller.ecom.storePreview')
  const common = await getTranslator(lang, 'common.actions')
  const header = await getTranslations('storefront.chrome.header')
  const reader = asLocale(await getLocale())
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className="studio-preview">
        {/* The design's links lead into the preview by themselves, also in a new tab. */}
        <LocaleRoutingProvider value={{ locale: reader, defaultLocale: DEFAULT_LOCALE, enabled: [reader], prefixed: false, base: previewPath(token) }}>
          <div data-preview-page="">{region.isIndia ? body : <StorePreviewConfig region={region}>{body}</StorePreviewConfig>}</div>
        </LocaleRoutingProvider>
        <PhotoCredits credits={p.catalog.products.map(x => x.imageCredit)} className="break-words px-4 py-3 text-center text-xs text-foreground-muted" />
      </div>
      <PreviewBar
        token={token}
        name={p.name}
        lang={lang}
        dir={localeDir(lang)}
        menu={menus.long}
        filling={p.filling}
        words={{
          label: say('label'),
          about: say(p.ownProducts ? 'aboutOwn' : 'about', { name: p.name }),
          until: say('until', { date: createFormatters(lang, region).date(p.expiresAt) }),
          take: say('take'),
          later: say('later'),
          remove: say('remove'),
          removeTitle: say('removeTitle'),
          removeBody: say(p.knowsShop ? 'removeBody' : 'removeOnly'),
          keep: say('keep'),
          failed: say('failed'),
          close: common('close'),
          openMenu: header('openMenu'),
        }}
      />
      {/* Last, so the page shows before its fonts are there; from our own host, so no visitor's address goes to Google. */}
      <link rel="stylesheet" href={selfHostedFontsHref(look.theme)} />
    </>
  )
}
