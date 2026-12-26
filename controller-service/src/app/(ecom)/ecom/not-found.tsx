import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import Link from './EcomLink'
import { Display, Eyebrow, Pill } from './_ui'
import { Zari } from './_ui/motion'
import { INDIA_ONLY, TOOLS, isIndiaTool } from './tools/registry'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('controller.ecom')
  return { title: t('notFound.title'), robots: { index: false, follow: true } }
}

/** 404 on the ecom host: the Jeffi Commerce name, and the pages people come for. */
export default async function EcomNotFound() {
  const t = await getTranslations('controller.ecom')
  // [href, label, class]: India-only tools leave the list for visitors elsewhere (CSS only).
  const links: [string, string, string?][] = [
    ['/pricing', t('site.nav.pricing')],
    ['/apps', t('site.footer.apps')],
    ['/tools', t('site.footer.tools')],
    ...TOOLS.map(x => [`/tools/${x.slug}`, t(`tools.${x.key}.name`), isIndiaTool(x.key) ? INDIA_ONLY : undefined] as [string, string, string?]),
    ['/partners', t('site.footer.partners')],
  ]
  return (
    <div className="text-foreground">
      <section className="w-full px-4 sm:px-6 lg:px-12 pt-12 pb-10 sm:pt-20 sm:pb-14">
        <Eyebrow>404</Eyebrow>
        <Display as="h1" className="mt-3 text-4xl sm:text-6xl max-w-3xl">{t('notFound.title')}</Display>
        <p className="mt-4 text-lg text-foreground-secondary max-w-2xl break-words">{t('notFound.body')}</p>
        <div className="mt-8 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
          <Pill href="/" className="w-full sm:w-auto px-8 py-4 text-base">{t('notFound.home')}</Pill>
          <Pill href="/signup" tone="sand" className="w-full sm:w-auto px-8 py-4 text-base">{t('site.footer.startStore')}</Pill>
        </div>
      </section>
      <Zari className="mx-4 sm:mx-6 lg:mx-12" />
      <nav aria-label={t('site.footer.productAria')} className="w-full px-4 sm:px-6 lg:px-12 py-10 sm:py-14">
        <ul className="flex flex-wrap gap-2">
          {links.map(([href, label, cls]) => (
            <li key={href} className={cls}>
              <Link href={href} className="inline-flex min-h-11 max-md:min-h-control items-center rounded-full org-sand org-sand-hover px-4 py-2 text-sm font-semibold ecom-focus">{label}</Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
