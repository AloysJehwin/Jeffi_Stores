import { getTranslations } from 'next-intl/server'
import { ecomMetadata } from '@controller/lib/ecom/seo'
import HowSteps from '../apps/[slug]/HowSteps'
import { Channels, Hero, Section, SellEnd, Topics } from './parts'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return ecomMetadata({ path: '/sell', title: t('sell.metaTitle'), description: t('sell.intro') })
}

export default async function SellPage() {
  const t = await getTranslations('controller.ecom')
  const steps = [1, 2, 3].map(n => ({ title: t(`sell.step${n}`), text: t(`sell.step${n}Text`) }))
  return (
    <div className="text-foreground">
      <Hero title={t('sell.title')} intro={t('sell.intro')} demo="marketplaces" />
      <Section title={t('sell.channelsTitle')}><Channels /></Section>
      <Section title={t('sell.topicsTitle')}><Topics /></Section>
      <Section title={t('sell.howTitle')}><HowSteps steps={steps} /></Section>
      <SellEnd title={t('sell.cta')} />
    </div>
  )
}
