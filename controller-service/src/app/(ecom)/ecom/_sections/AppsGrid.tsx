import Link from '../EcomLink'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { APP_COUNT, APP_GROUPS, appKey } from '@controller/app/(ecom)/ecom/apps'
import AppIcon, { Medallion, PlanTag, type MedallionTone } from '../apps/AppIcon'
import { Eyebrow, Display } from '../_ui'
import { Stagger, StaggerItem, CountUp } from '../_ui/motion'

// i18n-keys: controller.ecom.apps.groups.*
// i18n-keys: controller.ecom.apps.groupIntro.*
// i18n-keys: controller.ecom.apps.items.*

type Fill = 'paper' | 'band'

const FILLS: Record<Fill, string> = {
  paper: 'bg-surface-elevated',
  band: 'org-band',
}

type Tile = { span: string; fill: Fill; icon: string; seal: MedallionTone }

// The tiles in the order they stand, each row with groups of about the same number of apps, so no tile has a hole.
const TILES: Record<string, Tile> = {
  catalogue: { span: 'lg:col-span-7', fill: 'paper', icon: 'Package', seal: 'accent' },
  stock: { span: 'lg:col-span-5', fill: 'paper', icon: 'Warehouse', seal: 'accent' },
  sales: { span: 'lg:col-span-5', fill: 'band', icon: 'ShoppingCart', seal: 'amber' },
  fulfilment: { span: 'lg:col-span-7', fill: 'paper', icon: 'Truck', seal: 'accent' },
  finance: { span: 'lg:col-span-4', fill: 'paper', icon: 'FileText', seal: 'accent' },
  conversations: { span: 'lg:col-span-4', fill: 'paper', icon: 'MessageCircle', seal: 'accent' },
  b2b: { span: 'lg:col-span-4', fill: 'paper', icon: 'Building2', seal: 'accent' },
  marketing: { span: 'lg:col-span-4', fill: 'paper', icon: 'Megaphone', seal: 'accent' },
  channels: { span: 'lg:col-span-4', fill: 'paper', icon: 'Globe', seal: 'accent' },
  growth: { span: 'lg:col-span-4', fill: 'paper', icon: 'LayoutDashboard', seal: 'accent' },
}
const PLACE = Object.keys(TILES)
const place = (group: string) => (PLACE.includes(group) ? PLACE.indexOf(group) : PLACE.length)

// A group added to APP_GROUPS without a tile still renders instead of failing the home page.
const PLAIN: Tile = { span: 'lg:col-span-4', fill: 'paper', icon: 'LayoutGrid', seal: 'accent' }

export default function AppsGrid({ tags }: { tags: Record<string, string> }) {
  const t = useTranslations('controller.ecom')
  const tagged = Object.keys(tags).length > 0
  return (
    <section className="w-full px-4 sm:px-6 lg:px-12 py-12 sm:py-20">
      <Eyebrow>{t('apps.grid.eyebrow')}</Eyebrow>
      <Display className="mt-3 text-3xl sm:text-5xl max-w-2xl">{t('apps.grid.title')}</Display>
      <p className="text-foreground-secondary mt-4 text-base sm:text-lg max-w-2xl">
        {t('apps.grid.intro')}
        {tagged && ` ${t('apps.tagNote')}`}
      </p>
      <Stagger className="mt-8 sm:mt-10 grid w-full grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 sm:gap-5">
        {[...APP_GROUPS].sort((a, b) => place(a.group) - place(b.group)).map(group => {
          const tile = TILES[group.group] ?? PLAIN
          const dark = tile.fill === 'band'
          return (
            <StaggerItem key={group.group} className={clsx('min-w-0', tile.span)}>
              <div className={clsx('ecom-lift relative flex h-full flex-col overflow-hidden rounded-2xl p-5 sm:p-7', FILLS[tile.fill])}>
                <Link href={`/apps#${group.group}`} className="group relative flex min-h-11 items-center gap-3">
                  <Medallion name={tile.icon} tone={tile.seal} />
                  <h3 className="min-w-0 flex-1 font-display font-black text-2xl break-words">{t(`apps.groups.${group.group}`)}</h3>
                  <ArrowRight aria-hidden className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1 rtl:group-hover:translate-x-1" />
                </Link>
                <p className={clsx('relative mt-3 break-words text-sm sm:text-base', dark ? 'opacity-85' : 'text-foreground-secondary')}>{t(`apps.groupIntro.${group.group}`)}</p>
                <ul className="relative mt-auto flex flex-wrap gap-2 pt-5">
                  {group.apps.map(app => (
                    <li key={app.slug} className="max-w-full">
                      <Link
                        href={`/apps/${app.slug}`}
                        title={`${t(`apps.items.${appKey(app.slug)}.name`)} · ${t(`apps.items.${appKey(app.slug)}.blurb`)}`}
                        className={clsx(
                          'inline-flex min-h-11 max-md:min-h-control max-w-full items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors',
                          dark ? 'bg-white/10 text-[var(--org-band-text)] hover:bg-white/20 focus-visible:outline-[var(--org-coral)]' : 'org-mist org-mist-hover text-foreground'
                        )}
                      >
                        <AppIcon name={app.icon} className={clsx('h-4 w-4 shrink-0', dark ? 'text-[var(--org-coral)]' : 'org-accent-text')} />
                        <span className="min-w-0 truncate">{t(`apps.items.${appKey(app.slug)}.name`)}</span>
                        {tags[app.slug] && <PlanTag label={tags[app.slug]} />}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </StaggerItem>
          )
        })}
        <StaggerItem className="sm:col-span-2 lg:col-span-12">
          <Link href="/apps" className="ecom-lift group flex min-h-24 flex-wrap items-center justify-between gap-4 rounded-2xl bg-surface-elevated px-5 py-5 sm:px-8">
            <span className="flex min-w-0 items-baseline gap-3">
              <span className="shrink-0 font-display font-black text-5xl org-accent-text"><CountUp value={APP_COUNT} /></span>
              <span className="min-w-0 break-words text-base sm:text-lg text-foreground-secondary">{t('apps.grid.countLabel')}</span>
            </span>
            <span className="inline-flex max-w-full items-center gap-2 font-display font-bold ecom-accent-text">
              {t('apps.grid.cta')}
              <ArrowRight aria-hidden className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1 rtl:group-hover:translate-x-1" />
            </span>
          </Link>
        </StaggerItem>
      </Stagger>
    </section>
  )
}
