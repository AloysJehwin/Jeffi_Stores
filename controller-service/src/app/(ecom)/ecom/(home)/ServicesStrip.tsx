import Link from '../EcomLink'
import { useTranslations } from 'next-intl'
import { ArrowRight, FileText, Globe, Mail, MessageCircle, MessageSquareText, Server, LayoutTemplate, type LucideIcon } from 'lucide-react'
import { Eyebrow, Display, Pill } from '../_ui'
import { Marquee, Reveal } from '../_ui/motion'
import AppIcon from '../apps/AppIcon'
import { APP_GROUPS, appKey } from '../apps'

const chip = 'ecom-lift mx-1.5 inline-flex min-h-11 max-md:min-h-control shrink-0 items-center gap-2 rounded-full border border-border-default px-4 py-2 max-md:py-1.5 text-sm font-semibold text-foreground whitespace-nowrap hover:border-[var(--org-gold)]'

// The platform's own services next to the store apps.
const SERVICES: { key: string; icon: LucideIcon; href: string }[] = [
  { key: 'svcShowcase', icon: LayoutTemplate, href: '/pricing' },
  { key: 'svcWhatsapp', icon: MessageCircle, href: '/#apis' },
  { key: 'svcSms', icon: MessageSquareText, href: '/#apis' },
  { key: 'svcEmail', icon: Mail, href: '/#apis' },
  { key: 'svcDocuments', icon: FileText, href: '/#apis' },
  { key: 'svcDomains', icon: Globe, href: '/pricing' },
  { key: 'svcServer', icon: Server, href: '/pricing' },
]

/** "Everything your business sells, in one place": every store app and platform service in two drifting rows. */
export default function ServicesStrip() {
  const t = useTranslations('controller.ecom')
  const apps = APP_GROUPS.flatMap(g => g.apps)
  const half = Math.ceil(apps.length / 2)
  const appChip = (a: (typeof apps)[number]) => (
    <Link key={a.slug} href={`/apps/${a.slug}`} className={`${chip} bg-surface-elevated`}>
      <AppIcon name={a.icon} className="h-4 w-4 org-burgundy-text" />
      {t(`apps.items.${appKey(a.slug)}.name`)}
    </Link>
  )
  return (
    <section className="w-full py-14 sm:py-24">
      <Reveal className="px-4 sm:px-6 lg:px-12">
        <Eyebrow>{t('site.home.v2.servicesEyebrow')}</Eyebrow>
        <Display className="mt-3 text-3xl sm:text-4xl lg:text-5xl max-w-3xl">{t('site.home.v2.servicesTitle')}</Display>
        <p className="mt-4 max-w-2xl break-words text-lg text-foreground-secondary leading-relaxed">{t('site.home.v2.servicesBody')}</p>
      </Reveal>
      <div className="mt-8 space-y-3 sm:mt-12">
        <Marquee seconds={55}>
          {SERVICES.map(s => (
            <Link key={s.key} href={s.href} className={`${chip} org-gold-soft`}>
              <s.icon className="h-4 w-4 org-gold-text" aria-hidden />
              {t(`site.home.v2.${s.key}`)}
            </Link>
          ))}
          {apps.slice(0, half).map(appChip)}
        </Marquee>
        <Marquee seconds={70}>
          {apps.slice(half).map(appChip)}
          {SERVICES.map(s => (
            <Link key={s.key} href={s.href} className={`${chip} org-rose`}>
              <s.icon className="h-4 w-4 org-burgundy-text" aria-hidden />
              {t(`site.home.v2.${s.key}`)}
            </Link>
          ))}
        </Marquee>
      </div>
      <Reveal className="mt-8 px-4 sm:px-6 lg:px-12" delay={0.1}>
        <Pill href="/apps" tone="sand" className="max-w-full px-6 py-3">
          {t('site.home.v2.servicesAll')}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Pill>
      </Reveal>
    </section>
  )
}
