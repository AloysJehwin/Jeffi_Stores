import { useTranslations } from 'next-intl'
import { Sk } from '../../dashboard/_components/Skeleton'
import ShellLoading from '../ShellLoading'
import { INTL_STEPS, localizeSteps, statusSteps } from '../steps'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  // The country isn't known yet: the steps it words differently shimmer.
  const steps = localizeSteps(statusSteps(true), t).map(s => (INTL_STEPS.includes(s.icon) ? { ...s, label: '' } : s))
  return (
    <ShellLoading steps={steps} done={steps.length}>
      <div className="w-full min-w-0">
        <section className="org-band-burgundy rounded-[2rem] px-5 max-md:px-4 py-12 text-center sm:px-10 sm:py-16">
          <div className="mx-auto flex max-w-xl flex-col items-center">
            <span className="h-16 w-16 rounded-full border-2 border-[var(--org-gold)] sm:h-20 sm:w-20" />
            <div className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-[var(--org-gold-soft)]">{t('onboard.success.eyebrow')}</div>
            <h1 className="mt-2 max-w-full font-display text-3xl font-black leading-tight break-words text-[var(--org-band-text)] sm:text-5xl">{t('onboard.success.title')}</h1>
            <Sk className="mt-5 h-3.5 w-2/3" />
            <span className="mt-7 inline-flex min-h-11 max-md:min-h-control w-full items-center justify-center rounded-full bg-[var(--org-gold)] px-6 py-2.5 max-md:py-2 text-sm font-bold text-[var(--org-band)] sm:w-auto">{t('onboard.goToDashboard')}</span>
          </div>
        </section>
        <h2 className="mb-3 mt-8 text-xs font-semibold uppercase tracking-widest text-foreground-muted">{t('onboard.success.nextHeading')}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-3 rounded-[1.5rem] max-md:rounded-2xl org-sand p-5 max-md:p-4">
              <Sk className="h-10 w-10 rounded-full" />
              <Sk className="h-4 w-2/3" />
              <Sk className="h-3.5 w-full" />
            </div>
          ))}
        </div>
      </div>
    </ShellLoading>
  )
}
