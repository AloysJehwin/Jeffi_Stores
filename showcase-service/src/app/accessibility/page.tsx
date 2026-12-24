import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { cssVarsRule, googleFontsHref, normalizeTheme, themeCssVars } from '@jeffi/site-blocks'
import AccessibilityStatement from '@/components/visitor/AccessibilityStatement'
import { brandContrastCss } from '@/lib/a11y/brand-css'
import { currentSite } from '@showcase/lib/site'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const [site, t] = await Promise.all([currentSite().catch(() => null), getTranslations('common.accessibility')])
  if (!site || site.status === 'draft') return { robots: { index: false, follow: false } }
  return { title: `${t('metaTitle')} · ${site.business.name}`, description: t('intro', { name: site.business.name }), robots: { index: true, follow: true } }
}

// The same statement as the home page, in the site's own colours; reachable without a session.
export default async function ShowcaseAccessibilityPage() {
  const site = await currentSite()
  if (!site || site.status === 'draft') notFound()
  const theme = normalizeTheme(site.theme)
  const css = `${cssVarsRule('.showcase-site.showcase-site', themeCssVars(theme))}${brandContrastCss(theme, '.showcase-site.showcase-site')}.showcase-site{font-family:var(--font-body),var(--font-script,system-ui),system-ui,sans-serif;background:var(--color-surface);color:var(--color-foreground);min-height:100vh}`
  const [t, tc] = await Promise.all([getTranslations('showcase'), getTranslations('storefront.chrome')])
  return (
    <>
      <link rel="stylesheet" href={googleFontsHref(theme)} />
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className="showcase-site">
        <a href="#main-content" className="skip-link">{tc('skipToContent')}</a>
        <nav aria-label={t('accessibility.backLabel')} className="mx-auto max-w-3xl px-4 pt-6">
          <Link href="/" className="inline-flex min-h-11 items-center break-words text-sm font-medium text-accent-600 underline underline-offset-2">{t('accessibility.back', { name: site.business.name })}</Link>
        </nav>
        <main id="main-content" tabIndex={-1}>
          <AccessibilityStatement name={site.business.name} email={site.business.email || null} kind="showcase" />
        </main>
      </div>
    </>
  )
}
