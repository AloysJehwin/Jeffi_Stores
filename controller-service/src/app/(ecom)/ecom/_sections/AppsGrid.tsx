import Link from '../EcomLink'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { APP_COUNT, APP_GROUPS, appKey } from '@controller/app/(ecom)/ecom/apps'
import AppIcon, { Medallion, PlanTag, type MedallionTone } from '../apps/AppIcon'
import { Eyebrow, Display } from '../_ui'
import { Stagger, StaggerItem, CountUp, Zari } from '../_ui/motion'

// i18n-keys: controller.ecom.apps.groups.*
// i18n-keys: controller.ecom.apps.groupIntro.*
// i18n-keys: controller.ecom.apps.items.*

type Fill = 'paper' | 'band' | 'rose' | 'gold'

const FILLS: Record<Fill, string> = {
  paper: 'border border-border-default bg-surface-elevated',
  band: 'org-band-burgundy',
  rose: 'org-rose',
  gold: 'org-gold-soft',
}

type Tile = { span: string; fill: Fill; icon: string; seal: MedallionTone }

// Each group's place on the twelve-column bento, in APP_GROUPS order: 5+7, 7+5, 4+4+4, 4+4+4.
const TILES: Record<string, Tile> = {
  catalogue: { span: 'lg:col-span-5', fill: 'paper', icon: 'Package', seal: 'burgundy' },
  stock: { span: 'lg:col-span-7', fill: 'rose', icon: 'Warehouse', seal: 'burgundy' },
  sales: { span: 'lg:col-span-7', fill: 'band', icon: 'ShoppingCart', seal: 'gold' },
  fulfilment: { span: 'lg:col-span-5', fill: 'paper', icon: 'Truck', seal: 'burgundy' },
  finance: { span: 'lg:col-span-4', fill: 'paper', icon: 'FileText', seal: 'gold' },
  marketing: { span: 'lg:col-span-4', fill: 'gold', icon: 'Megaphone', seal: 'burgundy' },
  conversations: { span: 'lg:col-span-4', fill: 'rose', icon: 'MessageCircle', seal: 'burgundy' },
  channels: { span: 'lg:col-span-4', fill: 'band', icon: 'Globe', seal: 'gold' },
  b2b: { span: 'lg:col-span-4', fill: 'paper', icon: 'Building2', seal: 'sage' },
  growth: { span: 'lg:col-span-4', fill: 'gold', icon: 'LayoutDashboard', seal: 'burgundy' },
}

// A group added to APP_GROUPS without a tile still renders instead of failing the home page.
const PLAIN: Tile = { span: 'lg:col-span-4', fill: 'paper', icon: 'LayoutGrid', seal: 'burgundy' }

export default function AppsGrid({ tags }: { tags: Record<string, string> }) {
  const t = useTranslations('controller.ecom')
  const tagged = Object.keys(tags).length > 0
  return (
    <section className="w-full px-4 sm:px-6 lg:px-12 py-12 sm:py-20">
      <Eyebrow>{t('apps.grid.eyebrow')}</Eyebrow>
      <Display className="mt-3 text-3xl sm:text-4xl lg:text-5xl max-w-2xl">{t('apps.grid.title')}</Display>
      <p className="text-foreground-secondary mt-4 text-base sm:text-lg max-w-2xl">
        {t('apps.grid.intro')}
        {tagged && ` ${t('apps.tagNote')}`}
      </p>
      <Stagger className="mt-8 sm:mt-10 grid w-full grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 sm:gap-5">
        {APP_GROUPS.map(group => {
          const tile = TILES[group.group] ?? PLAIN
          const dark = tile.fill === 'band'
          return (
            <StaggerItem key={group.group} className={clsx('min-w-0', tile.span)}>
              <div className={clsx('ecom-lift relative flex h-full flex-col overflow-hidden rounded-[2rem] p-5 sm:p-7', FILLS[tile.fill])}>
                {dark && (
                  <>
                    <Zari className="absolute inset-x-8 top-0" />
                    <span aria-hidden className="ecom-float-slow absolute -end-12 -top-12 h-40 w-40 rounded-full border border-[var(--org-gold)] opacity-30" />
                  </>
                )}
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
                          dark ? 'bg-white/10 text-[var(--org-band-text)] hover:bg-white/20 focus-visible:outline-[var(--org-gold)]' : tile.fill === 'paper' ? 'org-sand org-sand-hover text-foreground' : 'bg-surface-elevated text-foreground hover:bg-surface'
                        )}
                      >
                        <AppIcon name={app.icon} className={clsx('h-4 w-4 shrink-0', dark ? 'text-[var(--org-gold)]' : 'org-burgundy-text')} />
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
          <Link href="/apps" className="ecom-lift group flex min-h-24 flex-wrap items-center justify-between gap-4 rounded-[2rem] border border-[var(--org-gold)] bg-surface-elevated px-5 py-5 sm:px-8">
            <span className="flex min-w-0 items-baseline gap-3">
              <span className="shrink-0 font-display font-black text-5xl org-burgundy-text"><CountUp value={APP_COUNT} /></span>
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
