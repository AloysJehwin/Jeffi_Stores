import { UserPlus, Settings2, Rocket } from 'lucide-react'
import type { ComponentType } from 'react'
import { useTranslations } from 'next-intl'
import { Eyebrow, Display, NumberBadge } from '../_ui'
import { fromLabel } from './plan-facts'

interface Step {
  n: number
  title: string
  copy: string
  icon: ComponentType<{ className?: string }>
}

// Step 1 names the lowest plan price when it can be computed.
function steps(t: (key: any, values?: any) => string, fromInr: number | null): Step[] {
  return [
    {
      n: 1,
      title: t('site.how.step1Title'),
      copy: fromInr ? t('site.how.step1CopyFrom', { price: fromLabel(t, fromInr) }) : t('site.how.step1Copy'),
      icon: UserPlus,
    },
    { n: 2, title: t('site.how.step2Title'), copy: t('site.how.step2Copy'), icon: Settings2 },
    { n: 3, title: t('site.how.step3Title'), copy: t('site.how.step3Copy'), icon: Rocket },
  ]
}

export default function HowItWorks({ fromInr }: { fromInr: number | null }) {
  const t = useTranslations('controller.ecom')
  return (
    <section className="w-full px-4 sm:px-6 lg:px-12 py-12 sm:py-20">
      <Eyebrow>{t('site.how.eyebrow')}</Eyebrow>
      <Display className="mt-3 text-3xl sm:text-4xl lg:text-5xl">{t('site.how.title')}</Display>
      <ol className="mt-8 sm:mt-12 grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-10 md:gap-8 w-full">
        {steps(t, fromInr).map((s, i) => (
          <li key={s.n} className="flex items-start gap-4 md:block">
            <NumberBadge n={s.n} tone={i === 2 ? 'sage' : 'peach'} className="shrink-0 max-md:w-12 max-md:h-12 max-md:text-lg" />
            <div className="min-w-0">
              <h3 className="font-display font-black text-xl sm:text-2xl text-foreground mt-2.5 md:mt-6">{s.title}</h3>
              <p className="mt-2 md:mt-3 text-base text-foreground-secondary leading-relaxed">{s.copy}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
