import { getTranslator } from '@jeffi/i18n/load'
import { DEFAULT_LOCALE, type Locale } from '@jeffi/i18n'
import { ecomHref } from '@/lib/i18n/ecom-paths'
import { queryMany } from '@/lib/shared/db'
import { ROOT_DOMAIN } from '@/lib/tenant-registry/shared'
import { pickService, type EcomService } from '@/lib/social/surface'
import type { ResolvedSubject, Subject } from '@/lib/social/recurring'
import { APP_GROUPS, appKey } from '@controller/app/(ecom)/ecom/apps'

// What ecom's social posts promote: the store plans, the apps and the platform services sold on ecom.jeffistores.in,
// each with the page to link, in the post's language: names and blurbs from that language's catalog, URLs with its ecom
// prefix. Plan names and blurbs come from the plans table (English facts the AI writes up in the language).

export const ecomOrigin = () => (process.env.NEXT_PUBLIC_ECOM_URL || `https://ecom.${ROOT_DOMAIN}`).replace(/\/$/, '')

const PLATFORM_SERVICES: Array<{ key: string; href: string }> = [
  { key: 'svcShowcase', href: '/pricing' },
  { key: 'svcWhatsapp', href: '/#apis' },
  { key: 'svcSms', href: '/#apis' },
  { key: 'svcEmail', href: '/#apis' },
  { key: 'svcDocuments', href: '/#apis' },
  { key: 'svcDomains', href: '/pricing' },
  { key: 'svcServer', href: '/pricing' },
]

export async function ecomServices(locale: Locale = DEFAULT_LOCALE): Promise<EcomService[]> {
  const origin = ecomOrigin()
  const link = (path: string) => `${origin}${ecomHref(path, locale)}`
  const [t, plans] = await Promise.all([
    getTranslator(locale, 'controller.ecom'),
    queryMany<{ slug: string; name: string; monthly_price_inr: string | null }>(
      `SELECT slug, name, monthly_price_inr FROM plans WHERE is_active AND product = 'store' ORDER BY tier`
    ).catch(() => []),
  ])
  const out: EcomService[] = plans.map(p => {
    const price = Number(p.monthly_price_inr ?? 0)
    return {
      id: `plan:${p.slug}`,
      kind: 'plan',
      name: `${p.name} plan`,
      blurb: price ? `Online store plan, ₹${price.toLocaleString('en-IN')} a month` : 'Online store plan, no platform fee',
      url: link('/pricing'),
    }
  })
  for (const g of APP_GROUPS) {
    for (const a of g.apps) {
      const k = `apps.items.${appKey(a.slug)}`
      out.push({ id: `app:${a.slug}`, kind: 'app', name: t(`${k}.name`), blurb: t(`${k}.blurb`), url: link(`/apps/${a.slug}`), group: t(`apps.groups.${g.group}`) })
    }
  }
  for (const s of PLATFORM_SERVICES) {
    out.push({ id: `service:${s.key}`, kind: 'service', name: t(`site.home.v2.${s.key}`), blurb: '', url: link(s.href) })
  }
  return out
}

/** An AI recurring run's ecom service: the one picked, or the next of a kind (or of all) in rotation. */
export function ecomSubject(load: (locale: Locale) => Promise<EcomService[]>) {
  const cache = new Map<Locale, Promise<EcomService[]>>()
  return async (subject: Subject, index: number, language: Locale = DEFAULT_LOCALE): Promise<ResolvedSubject | null> => {
    if (!cache.has(language)) cache.set(language, load(language))
    const s = pickService(await cache.get(language)!, subject.kind === 'service' ? subject.id : null, index)
    return s ? { name: s.name, description: s.blurb, url: s.url } : null
  }
}
