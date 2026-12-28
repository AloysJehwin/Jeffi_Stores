import { useTranslations } from 'next-intl'
import { LoadingForm, LoadingKpis } from '@/components/admin/kit/skeleton'

// Loading shapes of the campaign, segment and dataset forms, with their real section titles and labels. Server-safe.

export function CampaignFormLoading() {
  const t = useTranslations('controller.marketing')
  return (
    <LoadingForm
      sections={[
        { title: t('campaigns.editor.basics'), fields: [t('campaigns.editor.name'), t('campaigns.editor.kind'), t('campaigns.editor.segment')], cols: 3 },
        { title: t('campaigns.ai.briefTitle'), description: t('campaigns.ai.briefHint'), fields: [t('campaigns.ai.goal'), t('campaigns.ai.audience'), t('campaigns.ai.offer'), t('campaigns.ai.tone')], cols: 2 },
        { title: t('campaigns.editor.schedule'), fields: [t('campaigns.editor.start'), t('campaigns.editor.rate'), t('campaigns.editor.quietStart'), t('campaigns.editor.quietEnd')], cols: 2 },
      ]}
    />
  )
}

export function SegmentFormLoading() {
  const t = useTranslations('controller.marketing')
  return (
    <>
      <LoadingForm
        footer={false}
        sections={[
          { title: t('campaigns.segments.basics'), fields: [t('campaigns.segments.name'), t('campaigns.segments.description'), t('campaigns.segments.datasets')], cols: 3 },
          { title: t('campaigns.ai.audienceTitle'), description: t('campaigns.ai.audienceHint'), fields: [t('campaigns.ai.audienceTitle')], cols: 1 },
          { title: t('campaigns.segments.conditions'), fields: [], cols: 1 },
        ]}
      />
      <LoadingKpis labels={[t('campaigns.segments.contacts'), t('campaigns.segments.withEmail'), t('campaigns.segments.withPhone'), t('campaigns.consent.opted_in'), t('campaigns.segments.excluded')]} />
    </>
  )
}
