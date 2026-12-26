import Link from '../../EcomLink'
import { notFound } from 'next/navigation'
import clsx from 'clsx'
import { getTranslations } from 'next-intl/server'
import { ecomMetadata } from '@controller/lib/ecom/seo'
import { Check, Minus } from 'lucide-react'
import { appKey, appPlans, appPlanTags, findApp, relatedApps } from '@controller/app/(ecom)/ecom/apps'
import { Medallion, GROUP_TONE } from '@controller/app/(ecom)/ecom/apps/AppIcon'
import CtaBand from '@controller/app/(ecom)/ecom/apps/CtaBand'
import AppDemo from '@controller/app/(ecom)/ecom/apps/_demos'
import { Eyebrow, Display, Pill } from '@controller/app/(ecom)/ecom/_ui'
import { Reveal, Stagger, StaggerItem, Zari } from '@controller/app/(ecom)/ecom/_ui/motion'
import { loadPlanFacts, plansLine } from '@controller/app/(ecom)/ecom/_sections/plan-facts'
import HowSteps from './HowSteps'
import RelatedApps from './RelatedApps'
import { INDIA_ONLY, isIndiaTool, toolsForApp } from '@controller/app/(ecom)/ecom/tools/registry'

export const dynamic = 'force-dynamic'

// i18n-keys: controller.ecom.apps.groups.*
// i18n-keys: controller.ecom.apps.items.*

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const t = await getTranslations('controller.ecom')
  const app = findApp((await params).slug)
  if (!app) return { title: t('apps.title') }
  const key = appKey(app.slug)
  const description = ['blurb', 'feature1', 'feature2', 'feature3'].map(k => t(`apps.items.${key}.${k}`)).join(' · ')
  return ecomMetadata({ path: `/apps/${app.slug}`, title: `${t(`apps.items.${key}.name`)}: ${t(`apps.items.${key}.headline`)}`, description })
}

function Heading({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return (
    <Reveal className="mx-auto max-w-2xl text-center">
      <Eyebrow>{eyebrow}</Eyebrow>
      <Display className="mt-3 text-3xl sm:text-4xl lg:text-5xl">{title}</Display>
      {body && <p className="mt-4 break-words text-base sm:text-lg text-foreground-secondary">{body}</p>}
    </Reveal>
  )
}

export default async function AppDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const app = findApp(slug)
  if (!app) notFound()
  const t = await getTranslations('controller.ecom')
  const { plans, matrix, fromInr } = await loadPlanFacts()
  const key = appKey(app.slug)
  const name = t(`apps.items.${key}.name`)
  const group = t(`apps.groups.${app.group}`)
  const rows = appPlans(app.scope, plans, matrix)
  const everyPlan = rows.length > 0 && rows.every(r => r.included)
  const startsAt = rows.findIndex(r => r.included)
  const tag = appPlanTags(plans, matrix)[app.slug]
  const planNote = everyPlan ? t('apps.detail.everyPlan') : tag ? t('apps.detail.comesWith', { plan: tag }) : null
  const steps = [1, 2, 3].map(n => ({ title: t(`apps.items.${key}.step${n}`), text: t(`apps.items.${key}.step${n}Text`) }))
  const features = [
    ...[1, 2, 3, 4].map(n => t(`apps.items.${key}.feature${n}`)),
    t('apps.detail.samePlatform'),
    t('apps.detail.ownSubdomain'),
  ]
  const related = relatedApps(app.slug).map(a => ({
    slug: a.slug,
    icon: a.icon,
    tone: GROUP_TONE[a.group],
    name: t(`apps.items.${appKey(a.slug)}.name`),
    blurb: t(`apps.items.${appKey(a.slug)}.blurb`),
  }))
  const tools = toolsForApp(app.slug)

  return (
    <div className="bg-surface text-foreground">
      <section className="relative overflow-hidden">
        <div aria-hidden className="org-gold-soft ecom-float-slow absolute -top-32 -start-32 h-80 w-80 rounded-full" />
        <div aria-hidden className="org-rose ecom-float absolute -bottom-40 -end-32 h-96 w-96 rounded-full" />
        <div className="relative w-full px-4 sm:px-6 lg:px-12 pt-6 pb-12 sm:pt-10 sm:pb-16">
          <nav className="mb-6 sm:mb-8 text-sm text-foreground-muted">
            <Link href="/apps" className="inline-block py-3 -my-3 hover:text-foreground max-md:min-w-control">{t('apps.title')}</Link>
            <span className="mx-2">/</span>
            <Link href={`/apps#${app.group}`} className="inline-block py-3 -my-3 text-foreground-secondary hover:text-foreground max-md:min-w-control">{group}</Link>
          </nav>

          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.6fr] items-start gap-10">
            <Reveal className="min-w-0">
              <Medallion name={app.icon} size="lg" tone={GROUP_TONE[app.group] === 'gold' ? 'gold' : 'burgundy'} />
              <Eyebrow className="mt-6">{group}</Eyebrow>
              <Display as="h1" className="mt-2 text-4xl sm:text-5xl lg:text-6xl">{name}</Display>
              <p className="mt-4 break-words font-display text-xl sm:text-2xl font-bold leading-snug org-burgundy-text">{t(`apps.items.${key}.headline`)}</p>
              <p className="mt-3 break-words text-base sm:text-lg text-foreground-secondary">{t(`apps.items.${key}.blurb`)}</p>
              {planNote && (
                <p className="mt-4 inline-flex max-w-full items-center gap-2 rounded-full org-sage px-4 py-1.5 text-sm font-semibold org-sage-text max-sm:rounded-2xl">
                  <Check aria-hidden className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 break-words sm:truncate" title={planNote}>{planNote}</span>
                </p>
              )}
              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <Pill href="/signup" className="ecom-sheen min-h-12 w-full sm:w-auto px-7">{t('apps.startStore')}</Pill>
                <Pill href="#walkthrough" tone="sand" className="min-h-12 w-full lg:hidden sm:w-auto">{t('apps.detail.tryIt')}</Pill>
                <Pill href="/apps" tone="ghost" className="min-h-12">{t('apps.allApps')}</Pill>
              </div>
              <p className="mt-3 text-sm text-foreground-muted">{plansLine(t, fromInr)}</p>
            </Reveal>

            <Reveal delay={0.12} className="min-w-0">
              <div id="walkthrough" className="scroll-mt-20">
                <AppDemo slug={slug} />
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      <Zari />

      <section className="w-full px-4 sm:px-6 lg:px-12 py-14 sm:py-20">
        <Heading eyebrow={t('apps.detail.howEyebrow')} title={t('apps.detail.howTitle', { name })} />
        <div className="mx-auto mt-10 sm:mt-12 max-w-5xl">
          <HowSteps steps={steps} />
        </div>
      </section>

      <section className="org-sand w-full px-4 sm:px-6 lg:px-12 py-14 sm:py-20">
        <Heading eyebrow={t('apps.detail.getEyebrow')} title={t('apps.detail.getTitle')} />
        <Stagger as="ul" className="mx-auto mt-8 sm:mt-10 grid max-w-6xl grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {features.map(f => (
            <StaggerItem as="li" key={f}>
              <div className="ecom-lift flex h-full items-start gap-3 rounded-[1.5rem] bg-surface-elevated p-5">
                <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full org-sage org-sage-text"><Check className="h-4 w-4" /></span>
                <span className="min-w-0 break-words pt-1 text-sm sm:text-base text-foreground">{f}</span>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      {rows.length > 0 && (
        <section className="w-full px-4 sm:px-6 lg:px-12 py-14 sm:py-20">
          <Heading eyebrow={t('apps.detail.plansEyebrow')} title={t('apps.detail.plansTitle')} body={t('apps.detail.plansBody', { name })} />
          <Stagger as="ul" className="mx-auto mt-8 sm:mt-10 grid max-w-5xl grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3 sm:gap-4">
            {rows.map((p, i) => (
              <StaggerItem as="li" key={p.slug}>
                <div className={clsx('relative h-full min-w-0 overflow-hidden break-words rounded-[1.5rem] border p-4 sm:p-5', p.included ? 'border-[var(--org-gold)] bg-surface-elevated' : 'border-border-default org-sand')}>
                  {i === startsAt && !everyPlan && <span aria-hidden className="ecom-zari absolute inset-x-0 top-0" />}
                  <span aria-hidden className={clsx('grid h-9 w-9 place-items-center rounded-full', p.included ? 'org-burgundy-bg' : 'bg-surface-elevated text-foreground-muted')}>
                    {p.included ? <Check className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
                  </span>
                  <p className="mt-3 font-display text-xl font-black text-foreground break-words">{p.name}</p>
                  <p className={clsx('mt-1 text-sm', p.included ? 'text-foreground-secondary' : 'text-foreground-muted')}>
                    {p.included ? t('apps.detail.included') : t('apps.detail.notIncluded')}
                  </p>
                  {i === startsAt && !everyPlan && <p className="mt-2 text-xs font-bold uppercase tracking-wider ecom-accent-text">{t('apps.detail.startsHere')}</p>}
                </div>
              </StaggerItem>
            ))}
          </Stagger>
          <div className="mt-8 text-center">
            <Pill href="/pricing" tone="ghost" className="min-h-11 max-md:min-h-control text-base">{t('apps.comparePlans')}</Pill>
          </div>
        </section>
      )}

      {tools.length > 0 && (
        <section className={clsx('w-full px-4 sm:px-6 lg:px-12 pb-10 sm:pb-14 text-center', tools.every(x => isIndiaTool(x.key)) && INDIA_ONLY)}>
          <h2 className="font-display font-black text-xl">{t('apps.detail.relatedTools')}</h2>
          <ul className="mt-3 flex flex-wrap justify-center gap-2">
            {tools.map(x => (
              <li key={x.slug} className={isIndiaTool(x.key) ? INDIA_ONLY : undefined}>
                <Link href={`/tools/${x.slug}`} className="inline-flex min-h-11 max-md:min-h-control items-center rounded-full org-sand org-sand-hover px-4 py-2 text-sm font-semibold ecom-focus">{t(`tools.${x.key}.name`)}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="w-full overflow-hidden pt-4 pb-6 sm:pb-10">
        <div className="px-4 sm:px-6 lg:px-12">
          <Heading eyebrow={t('apps.detail.relatedEyebrow')} title={t('apps.detail.relatedTitle', { name })} />
        </div>
        <div className="mt-8">
          <RelatedApps apps={related} />
        </div>
      </section>

      <CtaBand
        title={t('apps.detail.ctaTitle', { name })}
        body={t('apps.detail.ctaBody')}
        note={plansLine(t, fromInr)}
        primary={{ href: '/signup', label: t('apps.startStore') }}
        secondary={{ href: '/pricing', label: t('apps.comparePlans') }}
      />
    </div>
  )
}
