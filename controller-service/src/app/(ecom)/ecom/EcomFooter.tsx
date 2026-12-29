import Link from './EcomLink'
import { getTranslations } from 'next-intl/server'
import { Zari } from './_ui/motion'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { socialProfiles } from '@controller/lib/ecom/seo'
import { INDIA_ONLY, TOOLS, isIndiaTool } from './tools/registry'
import { EcomCookieSettings } from './_visitor/Visitor'
import EcomLanguage from './EcomLanguage'
import { SUPPORT_EMAIL } from './_ui/contact'

// The operator and address as published in the legal pages (lib/legals/policies.ts, Grievance Redressal).
const OPERATOR = 'Jeffi Stores'
const ADDRESS = 'Sanjay Gandhi Chowk, Station Road, Raipur, CG 490092'

// /legal is served on this host by the storefront app, so these are plain links, not client-side routes.
// i18n-keys: controller.ecom.site.footer.*
const LEGAL = [
  ['privacy', '/legal/privacy-policy'],
  ['terms', '/legal/terms-and-conditions'],
  ['refund', '/legal/return-refund-policy'],
  ['shipping', '/legal/shipping-policy'],
  ['merchant', '/legal/merchant-agreement'],
  ['grievance', '/legal/grievance-redressal'],
] as const

function phoneParts(raw: string | null | undefined): { label: string; tel: string } | null {
  const d = (raw || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')
  if (d.length !== 10) return raw ? { label: raw, tel: raw.replace(/[^\d+]/g, '') } : null
  return { label: `+91 ${d.slice(0, 5)} ${d.slice(5)}`, tel: `+91${d}` }
}

export default async function EcomFooter() {
  const phone = phoneParts((await getStoreIdentity().catch(() => null))?.phone)
  const t = await getTranslations('controller.ecom')
  const tChrome = await getTranslations('storefront.chrome')
  const link = 'hover:text-white hover:underline max-md:inline-flex max-md:min-h-11 max-md:min-w-control max-md:items-center max-md:justify-center'
  const social = socialProfiles()
  const head = 'text-xs font-semibold uppercase tracking-widest text-[var(--org-gold)]'
  return (
    <footer className="org-band-burgundy text-sm">
      <Zari />
      <div className="w-full px-4 sm:px-6 lg:px-12 py-10 sm:py-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0">
          <div className="font-display font-black text-lg text-white">Jeffi Commerce</div>
          <p className="mt-2 max-w-xs opacity-80">{t('site.footer.tagline', { operator: OPERATOR })}</p>
          <nav aria-label={t('site.footer.productAria')} className="mt-4 flex flex-wrap gap-x-4 gap-y-0 sm:gap-y-2">
            <Link href="/pricing" className={link}>{t('site.nav.pricing')}</Link>
            <Link href="/apps" className={link}>{t('site.footer.apps')}</Link>
            <Link href="/help" className={link}>{t('help.navLabel')}</Link>
            <Link href="/#apis" className={link}>{t('site.nav.apis')}</Link>
            <Link href="/tools" className={link}>{t('site.footer.tools')}</Link>
            <Link href="/partners" className={link}>{t('site.footer.partners')}</Link>
            <Link href="/signup" className={link}>{t('site.footer.startStore')}</Link>
          </nav>
          {social.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-0 sm:gap-y-2">
              {social.map(p => (
                <li key={p.key}>
                  <a href={p.url} target="_blank" rel="noopener noreferrer me" aria-label={p.label} className={link}>{p.label}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div className={head}>{t('site.footer.tools')}</div>
          <ul className="mt-3 space-y-0 opacity-90 sm:space-y-2">
            {TOOLS.map(x => (
              <li key={x.slug} className={`min-w-0 break-words${isIndiaTool(x.key) ? ` ${INDIA_ONLY}` : ''}`}><Link href={`/tools/${x.slug}`} className={link}>{t(`tools.${x.key}.name`)}</Link></li>
            ))}
          </ul>
        </div>
        <div>
          <div className={head}>{t('site.footer.contact')}</div>
          <ul className="mt-3 space-y-0 opacity-90 sm:space-y-2">
            <li className="min-w-0 break-words"><a href={`mailto:${SUPPORT_EMAIL}`} className={link}>{SUPPORT_EMAIL}</a></li>
            {phone && <li className="min-w-0 break-words"><a href={`tel:${phone.tel}`} className={link}>{phone.label}</a></li>}
            <li className="min-w-0 break-words">{OPERATOR}, {ADDRESS}</li>
          </ul>
        </div>
        <div>
          <div className={head}>{t('site.footer.policies')}</div>
          <ul className="mt-3 grid grid-cols-1 gap-x-2 gap-y-0 min-[400px]:grid-cols-2 sm:gap-y-2 lg:grid-cols-1">
            {LEGAL.map(([key, href]) => (
              <li key={href} className="min-w-0 break-words"><a href={href} className={link}>{t(`site.footer.${key}`)}</a></li>
            ))}
            <li className="min-w-0 break-words"><Link href="/accessibility" className={link}>{tChrome('footer.accessibility')}</Link></li>
            <EcomCookieSettings className={`${link} text-start`} />
          </ul>
        </div>
      </div>
      {/* Phones: the language on a line of its own at the start; from sm up always at the row's end (its list opens to match). */}
      <div className="w-full px-4 sm:px-6 lg:px-12 py-4 border-t border-[rgb(243_228_204/0.15)] flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-6 gap-y-2">
        <p className="text-xs opacity-70 max-sm:basis-full">{t('site.footer.rights', { year: String(new Date().getFullYear()), operator: OPERATOR })}</p>
        <EcomLanguage onBand className="text-sm" />
      </div>
    </footer>
  )
}
