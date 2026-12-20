import { getTranslations } from 'next-intl/server'
import { ecomMetadata } from '@controller/lib/ecom/seo'
import { APP_COUNT, APP_GROUPS, appPlanTags } from '@controller/app/(ecom)/ecom/apps'
import { Eyebrow, Display, Pill } from '@controller/app/(ecom)/ecom/_ui'
import { Reveal, CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { loadPlanFacts, plansLine } from '@controller/app/(ecom)/ecom/_sections/plan-facts'
import AppsExplorer from './AppsExplorer'
import HeroArt from './HeroArt'
import CtaBand from './CtaBand'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: '/apps', title: t('apps.metaTitle'), description: t('apps.metaDescription') })
}

export default async function AppsIndexPage() {
  const t = await getTranslations('controller.ecom')
  const { plans, matrix, fromInr } = await loadPlanFacts()
  const tags = appPlanTags(plans, matrix)
  const tagged = Object.keys(tags).length > 0
  const counts = [
    { value: APP_COUNT, label: t('apps.index.statApps') },
    { value: APP_GROUPS.length, label: t('apps.index.statAreas') },
  ]
  return (
    <div className="bg-surface text-foreground">
      <section className="relative overflow-hidden">
        <div aria-hidden className="org-gold-soft ecom-float-slow absolute -top-24 -right-24 w-72 h-72 sm:-top-40 sm:w-[30rem] sm:h-[30rem] rounded-full" />
        <div aria-hidden className="org-rose ecom-float absolute -bottom-40 -left-32 w-72 h-72 rounded-full" />
        <div className="relative grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] items-center gap-10 px-4 sm:px-6 lg:px-12 pt-10 pb-10 sm:pt-20 sm:pb-16">
          <Reveal className="min-w-0">
            <Eyebrow>{t('apps.index.eyebrow')}</Eyebrow>
            <Display as="h1" className="mt-3 text-5xl sm:text-6xl lg:text-7xl">{t('apps.allApps')}</Display>
            <p className="mt-4 sm:mt-5 max-w-2xl text-base sm:text-lg text-foreground-secondary">
              {t('apps.index.intro')}{tagged && ` ${t('apps.tagNote')}`}
            </p>
            <dl className="mt-6 sm:mt-8 flex flex-wrap gap-x-10 gap-y-4">
              {counts.map(c => (
                <div key={c.label} className="flex min-w-0 flex-col-reverse break-words">
                  <dt className="text-sm text-foreground-secondary">{c.label}</dt>
                  <dd className="font-display font-black text-4xl sm:text-5xl org-burgundy-text"><CountUp value={c.value} /></dd>
                </div>
              ))}
            </dl>
            <div className="mt-7 sm:mt-9 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:gap-6">
              <Pill href="/signup" className="ecom-sheen min-h-12 w-full sm:w-auto px-8 text-base">{t('apps.startStore')}</Pill>
              <Pill tone="ghost" href="/pricing" className="min-h-12 text-base">{t('apps.comparePlans')}</Pill>
            </div>
            <p className="mt-3 text-sm text-foreground-muted">{plansLine(t, fromInr)}</p>
          </Reveal>
          <div className="hidden lg:block"><HeroArt /></div>
        </div>
      </section>

      <AppsExplorer tags={tags} />

      <CtaBand
        title={t('apps.index.ctaTitle')}
        body={t('apps.index.ctaBody')}
        note={plansLine(t, fromInr)}
        primary={{ href: '/signup', label: t('apps.startStore') }}
        secondary={{ href: '/pricing', label: t('apps.comparePlans') }}
      />
    </div>
  )
}
