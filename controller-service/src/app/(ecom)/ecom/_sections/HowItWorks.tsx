import { useTranslations } from 'next-intl'
import { Eyebrow, Display } from '../_ui'
import { Reveal } from '../_ui/motion'
import Timeline, { type TimelineStep } from '../(home)/Timeline'
import { fromLabel } from './plan-facts'

// Step 1 names the lowest plan price when it can be computed.
function steps(t: (key: any, values?: any) => string, fromInr: number | null): TimelineStep[] {
  return [
    {
      n: 1,
      title: t('site.how.step1Title'),
      copy: fromInr ? t('site.how.step1CopyFrom', { price: fromLabel(t, fromInr) }) : t('site.how.step1Copy'),
      icon: 'UserPlus',
    },
    { n: 2, title: t('site.how.step2Title'), copy: t('site.how.step2Copy'), icon: 'Settings2' },
    { n: 3, title: t('site.how.step3Title'), copy: t('site.how.step3Copy'), icon: 'Rocket' },
    { n: 4, title: t('site.home.v2.howStep4Title'), copy: t('site.home.v2.howStep4Copy'), icon: 'Sprout' },
  ]
}

export default function HowItWorks({ fromInr }: { fromInr: number | null }) {
  const t = useTranslations('controller.ecom')
  return (
    <section className="w-full px-4 sm:px-6 lg:px-12 py-14 sm:py-24">
      <Reveal>
        <Eyebrow>{t('site.how.eyebrow')}</Eyebrow>
        <Display className="mt-3 text-3xl sm:text-4xl lg:text-5xl">{t('site.home.v2.howTitle')}</Display>
      </Reveal>
      <Timeline steps={steps(t, fromInr)} />
    </section>
  )
}
