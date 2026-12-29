import { getTranslations } from 'next-intl/server'
import { siteTranslationTargets, type SiteTranslationScope, type SiteTranslationTarget } from '@/lib/i18n/content/site-content'
import SiteTranslations from './SiteTranslations'

// The Translations card of a site editor (Site Builder, Homepage, Site Controls), its picker labelled in the admin's
// language with the editors' own names for pages, sections and layouts.

const humanize = (s: string) => s.replace(/[_-]+/g, ' ').replace(/^\w/, c => c.toUpperCase())

export default async function SiteTranslationsCard({ scope }: { scope: SiteTranslationScope }) {
  const [targets, t, tc] = await Promise.all([
    siteTranslationTargets(scope),
    getTranslations('admin.content.translations'),
    getTranslations('admin.core'),
  ])
  if (!targets.length) return null
  // i18n-keys: admin.core.siteBuilder.editor.pages.*
  // i18n-keys: admin.core.siteBuilder.editor.surfaces.*
  // i18n-keys: admin.core.siteBuilder.editor.audiences.*
  // i18n-keys: admin.core.homepage.sections.*
  // i18n-keys: admin.core.homepage.page.pages.*
  const name = (key: string, fallback: string) => (tc.has(key) ? tc(key) : humanize(fallback))
  const where = (x: SiteTranslationTarget) =>
    [
      x.surface ? name(`siteBuilder.editor.surfaces.${x.surface}`, x.surface) : null,
      x.audience === 'business' ? name('siteBuilder.editor.audiences.business', 'business') : null,
    ].filter(Boolean)
  const quoted = (s: string | null) => (s?.trim() ? `“${s.trim()}”` : null)
  const labelOf = (x: SiteTranslationTarget): string => {
    if (x.entity === 'store_text') return t('site.storeTexts')
    if (x.entity === 'store_policy') return x.title ?? humanize(x.id)
    if (x.entity === 'hero_slide') return [t('site.slide'), quoted(x.title), ...where(x)].filter(Boolean).join(' · ')
    if (x.entity === 'homepage_section') {
      const page = x.page && x.page !== 'home' ? name(`homepage.page.pages.${x.page}.tab`, x.page) : null
      return [name(`homepage.sections.${x.kind}.label`, x.kind), quoted(x.title), page, ...where(x)].filter(Boolean).join(' · ')
    }
    const page = x.page === 'custom' ? (x.title ?? `/p/${x.slug}`) : name(`siteBuilder.editor.pages.${x.page}`, x.page ?? x.kind)
    return [page, ...where(x)].join(' · ')
  }
  // i18n-keys: admin.content.translations.site.*
  return <SiteTranslations title={t(`site.${scope}Title`)} items={targets.map(x => ({ entity: x.entity, id: x.id, label: labelOf(x) }))} />
}
