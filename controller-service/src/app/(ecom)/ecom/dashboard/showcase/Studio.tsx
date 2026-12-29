import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Check, Globe, Inbox, Share2 } from 'lucide-react'
import { Display, Eyebrow, NumberBadge } from '../../_ui'
import { Marquee, Reveal, Stagger, StaggerItem, Zari } from '../../_ui/motion'
import Truncate from './Truncate'

// The Showcase list's own content: what a first site holds and how it is made, and ideas once there is one.

const STEPS = ['tell', 'design', 'publish'] as const
const TIPS = [
  { id: 'share', icon: Share2 },
  { id: 'domain', icon: Globe },
  { id: 'reply', icon: Inbox },
] as const

/** A page drawn in blocks that arrive one by one. Decoration only. */
function SketchPage() {
  return (
    <div aria-hidden className="relative min-w-0">
      <span className="org-gold-soft absolute -start-3 -top-3 h-16 w-16 rounded-full" />
      <span className="org-rose absolute -bottom-4 end-4 h-24 w-24 rounded-full" />
      <div className="org-chrome relative overflow-hidden rounded-2xl max-md:rounded-xl border border-border-secondary shadow-xl shadow-black/10">
        <div className="flex h-8 items-center gap-1.5 px-3">
          <span className="h-2 w-2 rounded-full" style={{ background: 'var(--org-burgundy)' }} />
          <span className="h-2 w-2 rounded-full" style={{ background: 'var(--org-gold)' }} />
          <span className="h-2 w-2 rounded-full" style={{ background: 'var(--org-sage-deep)' }} />
        </div>
        <Stagger className="bg-surface-elevated">
          <StaggerItem className="org-band-burgundy p-6">
            <div className="h-3.5 w-2/3 rounded-full" style={{ background: 'var(--org-band-text)' }} />
            <div className="mt-2.5 h-2 w-1/2 rounded-full" style={{ background: 'var(--org-gold)' }} />
            <div className="mt-5 h-7 w-24 rounded-full" style={{ background: 'var(--org-band-text)' }} />
          </StaggerItem>
          <StaggerItem className="grid grid-cols-3 gap-3 p-4">
            {['org-sand', 'org-rose', 'org-gold-soft'].map(c => (
              <span key={c} className={`h-20 rounded-xl ${c}`} />
            ))}
          </StaggerItem>
          <StaggerItem className="space-y-2 px-4 pb-5">
            <span className="org-sand block h-7 rounded-lg" />
            <span className="org-sand block h-7 rounded-lg" />
            <span className="ecom-accent-bg block h-7 w-28 rounded-full" />
          </StaggerItem>
        </Stagger>
      </div>
    </div>
  )
}

/** No site yet: the offer, a sketch of the page, what goes on it and the three steps. */
export function EmptyStudio({ points, href }: { points: string[]; href: string }) {
  const t = useTranslations('controller.ecom')
  const parts = [
    t('showcase.content.services.title'),
    t('showcase.content.work.title'),
    t('showcase.content.reviews.title'),
    t('showcase.content.stats.title'),
    t('showcase.content.faqs.title'),
    t('showcase.analytics.targets.call'),
    t('showcase.analytics.targets.whatsapp'),
    t('showcase.analytics.targets.email'),
    t('showcase.analytics.targets.map'),
    t('showcase.home.form'),
  ]
  return (
    <div className="space-y-10">
      <Reveal>
        <section className="grid grid-cols-1 gap-8 overflow-hidden rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-5 max-md:p-4 sm:p-8 lg:grid-cols-2 lg:items-center">
          <div className="min-w-0">
            <ul className="space-y-3 text-sm text-foreground-secondary">
              {points.map(p => (
                <li key={p} className="flex gap-3">
                  <span aria-hidden className="org-sage org-sage-text mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <span className="min-w-0 break-words">{p}</span>
                </li>
              ))}
            </ul>
            <Link href={href} className="ecom-accent-bg ecom-sheen mt-7 inline-flex min-h-11 max-md:min-h-control max-w-full items-center rounded-full px-6 py-2.5 max-md:py-2 text-sm font-semibold text-white">
              <Truncate>{t('showcase.list.create')}</Truncate>
            </Link>
          </div>
          <SketchPage />
        </section>
      </Reveal>

      <Reveal>
        <Eyebrow className="mb-3">{t('showcase.home.holds')}</Eyebrow>
        <Marquee seconds={36}>
          {parts.map(p => (
            <span key={p} className="org-sand me-3 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold text-foreground">{p}</span>
          ))}
        </Marquee>
      </Reveal>

      <section>
        <Reveal>
          <Eyebrow>{t('showcase.home.howEyebrow')}</Eyebrow>
          <Display className="mt-2 text-2xl sm:text-3xl">{t('showcase.home.howTitle')}</Display>
          <Zari className="mt-5 w-40" />
        </Reveal>
        {/* i18n-keys: controller.ecom.showcase.home.steps.* */}
        <Stagger className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          {STEPS.map((id, i) => (
            <StaggerItem key={id} className="min-w-0">
              <div className="ecom-lift h-full break-words rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-6 max-md:p-4">
                <NumberBadge n={i + 1} className="!h-11 !w-11 !text-base" />
                <h3 className="mt-4 font-display text-lg font-black text-foreground">{t(`showcase.home.steps.${id}.title`)}</h3>
                <p className="mt-1.5 text-sm text-foreground-secondary">{t(`showcase.home.steps.${id}.body`)}</p>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </section>
    </div>
  )
}

/** Under the sites: ways to get more from them. */
export function StudioTips() {
  const t = useTranslations('controller.ecom')
  return (
    <section className="mt-12">
      <Reveal>
        <Eyebrow>{t('showcase.home.tipsEyebrow')}</Eyebrow>
        <Display className="mt-2 text-2xl sm:text-3xl">{t('showcase.home.tipsTitle')}</Display>
        <Zari className="mt-5 w-40" />
      </Reveal>
      {/* i18n-keys: controller.ecom.showcase.home.tips.* */}
      <Stagger className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
        {TIPS.map(({ id, icon: Icon }) => (
          <StaggerItem key={id} className="min-w-0">
            <div className="ecom-lift h-full break-words rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-6 max-md:p-4">
              <span aria-hidden className="org-rose org-burgundy-text inline-flex h-11 w-11 items-center justify-center rounded-full">
                <Icon className="h-5 w-5" />
              </span>
              <h3 className="mt-4 font-display text-lg font-black text-foreground">{t(`showcase.home.tips.${id}.title`)}</h3>
              <p className="mt-1.5 text-sm text-foreground-secondary">{t(`showcase.home.tips.${id}.body`)}</p>
            </div>
          </StaggerItem>
        ))}
      </Stagger>
    </section>
  )
}
