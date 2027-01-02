import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { ecomMetadata } from '@controller/lib/ecom/seo'
import HowSteps from '../../apps/[slug]/HowSteps'
import { ChannelMark, Channels, Hero, Points, Section, SellEnd, Topics } from '../parts'
import { sellChannel, sellTopic } from '../pages'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ page: string }> }

export async function generateMetadata({ params }: Props) {
  const { page } = await params
  const t = await getTranslations('controller.ecom')
  const channel = sellChannel(page)
  if (channel) return ecomMetadata({ path: `/sell/${page}`, title: `${t('sell.sellOn', { channel: channel.name })}: ${t(`sell.channels.${channel.id}.headline`)}`, description: t(`sell.channels.${channel.id}.intro`) })
  const topic = sellTopic(page)
  if (!topic) return { title: t('sell.metaTitle') }
  return ecomMetadata({ path: `/sell/${page}`, title: `${t(`sell.topics.${topic.slug}.name`)}: ${t(`sell.topics.${topic.slug}.headline`)}`, description: t(`sell.topics.${topic.slug}.intro`) })
}

/** One marketplace (/sell/amazon) or one topic (/sell/stock). */
export default async function SellDetailPage({ params }: Props) {
  const { page } = await params
  const t = await getTranslations('controller.ecom')
  const channel = sellChannel(page)
  if (channel) {
    const k = `sell.channels.${channel.id}`
    const name = { channel: channel.name }
    const steps = [
      { title: t('sell.step1'), text: t(`${k}.connect`) },
      { title: t('sell.step2'), text: t('sell.step2Text') },
      { title: t('sell.step3'), text: t('sell.step3Text') },
    ]
    return (
      <div className="text-foreground">
        <Hero crumb={channel.name} mark={<ChannelMark {...channel.mark} className="!h-14 !w-14 !text-xl" />} title={t('sell.sellOn', name)} headline={t(`${k}.headline`)} intro={t(`${k}.intro`)} demo="marketplaces" channel={channel.name} />
        <Section title={t('sell.getTitle')}><Points items={[1, 2, 3, 4].map(n => t(`${k}.p${n}`))} /></Section>
        <Section title={t('sell.howTitle')}>
          <HowSteps steps={steps} />
          <p className="mt-8 max-w-3xl text-sm text-foreground-muted">{t('sell.need', name)}</p>
        </Section>
        <Section title={t('sell.otherTitle')}><Channels without={channel.id} /></Section>
        <SellEnd title={t('sell.cta')} />
      </div>
    )
  }
  const topic = sellTopic(page)
  if (!topic) notFound()
  const k = `sell.topics.${topic.slug}`
  return (
    <div className="text-foreground">
      <Hero crumb={t(`${k}.name`)} title={t(`${k}.name`)} headline={t(`${k}.headline`)} intro={t(`${k}.intro`)} demo={topic.demo} />
      <Section title={t('sell.getTitle')}><Points items={[1, 2, 3, 4].map(n => t(`${k}.p${n}`))} /></Section>
      <Section title={t('sell.channelsTitle')}><Channels /></Section>
      <Section title={t('sell.topicsTitle')}><Topics without={topic.slug} /></Section>
      <SellEnd title={t('sell.cta')} />
    </div>
  )
}
