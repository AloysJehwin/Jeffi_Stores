import type { Metadata } from 'next'
import { businessView, pictureViews } from '@/lib/showcase/views'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { SHARE_SIZE, shareVersion } from '@showcase/lib/share-image'
import { markDataUrl } from '@/lib/site/monogram'
import { countryCodeFor } from '@/lib/shared/address-formats'

// Title, description and share cards from the business, and its LocalBusiness record for search engines.

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** The tab icon: their logo, else their mark (two letters of the name in the site's colours). */
const tabIcon = (site: ShowcaseSiteRow, logo: string | null) => logo || [{ url: markDataUrl(businessView(site.business).name, site.theme), type: 'image/svg+xml' }]
const absolute = (origin: string) => (u: string) => (u.startsWith('/') ? `${origin}${u}` : u)

/** The `showcase` translator. */
type Words = (key: string, values?: Record<string, string>) => string

export function siteMetadata(site: ShowcaseSiteRow, origin: string, t: Words): Metadata {
  const b = businessView(site.business)
  const lead = b.tagline || b.profession
  const title = lead ? `${b.name} – ${lead}` : b.name
  const placed = (what: string) => (b.location ? t('seo.inPlace', { what, place: b.location }) : what)
  const description = clip(b.about || [b.tagline, b.profession && placed(b.profession)].filter(Boolean).join('. ') || `${placed(b.name)}.`, 160)
  // The page's first picture (a work photo, else one made for the page) is the card; with none, the generated card
  // (/og.png: name, line and area on the site's colours), so a link always shows a large image.
  const abs = absolute(origin)
  const picture = pictureViews(site.content).find(p => p.image)?.image || null
  const image = picture ? { url: abs(picture) } : { url: `${origin}/og.png?v=${shareVersion(site)}`, ...SHARE_SIZE, alt: b.name }
  return {
    metadataBase: new URL(origin),
    title,
    description,
    alternates: { canonical: '/' },
    robots: site.status === 'live' && !site.workspaceSuspended ? { index: true, follow: true } : { index: false, follow: false },
    icons: { icon: tabIcon(site, b.logo && abs(b.logo)), apple: b.logo ? abs(b.logo) : `${origin}/mark.png?v=${shareVersion(site)}` },
    openGraph: { type: 'website', url: '/', siteName: b.name, title, description, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  }
}

/** The preview page's tags: never indexed, and a card with the name, tagline and area only (the token is in the image address). */
export function previewMetadata(site: ShowcaseSiteRow, token: string, origin: string, t: Words): Metadata {
  const b = businessView(site.business)
  const title = t('seo.previewTitle', { name: b.name })
  const description = clip([t('seo.previewDescription'), b.tagline].filter(Boolean).join(' '), 160)
  const image = { url: `${origin}/preview/og.png?t=${encodeURIComponent(token)}&v=${shareVersion(site)}`, ...SHARE_SIZE, alt: b.name }
  return {
    metadataBase: new URL(origin),
    title,
    description,
    robots: { index: false, follow: false, nocache: true },
    referrer: 'no-referrer',
    icons: { icon: tabIcon(site, b.logo && absolute(origin)(b.logo)) },
    openGraph: { type: 'website', siteName: b.name, title, description, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  }
}

/** schema.org LocalBusiness, as JSON safe to put in a script tag; the address in the site's country (its workspace's), IN only when none is known. */
export function localBusinessJsonLd(site: ShowcaseSiteRow, origin: string): string {
  const b = businessView(site.business)
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: b.name,
    url: `${origin}/`,
    ...(b.about || b.tagline ? { description: clip(b.about || b.tagline, 300) } : {}),
    ...(b.logo ? { image: b.logo.startsWith('/') ? `${origin}${b.logo}` : b.logo, logo: b.logo.startsWith('/') ? `${origin}${b.logo}` : b.logo } : {}),
    ...(b.phone ? { telephone: b.phone } : {}),
    ...(b.email ? { email: b.email } : {}),
    ...(b.address || b.city
      ? { address: { '@type': 'PostalAddress', ...(b.address ? { streetAddress: b.address } : {}), ...(b.city ? { addressLocality: b.city } : {}), ...(b.state ? { addressRegion: b.state } : {}), ...(b.pincode ? { postalCode: b.pincode } : {}), addressCountry: countryCodeFor(site.country) ?? 'IN' } }
      : {}),
    ...(b.mapUrl ? { hasMap: b.mapUrl } : {}),
    ...(b.socials.length ? { sameAs: b.socials.map(s => s.href) } : {}),
  }
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
