'use client'

import { Sparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import WizardDrafts from '@/components/admin/drafts/WizardDrafts'

/** New-scenario wizards left part-way. */
export default function ScenarioDrafts() {
  const t = useTranslations('admin.customers')
  // i18n-keys: admin.customers.campaigns.drafts.step.*
  const stepLabel = (step: string) => (t.has(`campaigns.drafts.step.${step}`) ? t(`campaigns.drafts.step.${step}`) : step)
  return (
    <WizardDrafts
      endpoint="/api/admin/campaigns/scenarios/drafts"
      heading={t('campaigns.drafts.heading')}
      icon={<Sparkles className="h-4 w-4" />}
      writeScope="campaigns"
      label={d => d.title || (d.name as string | null) || t('campaigns.drafts.untitled')}
      detail={d => (d.step ? stepLabel(d.step as string) : null)}
      resumeHref={id => ap(`/admin/campaigns/scenarios/new?draft=${id}`)}
      discardMessage={t('campaigns.drafts.discardMessage')}
    />
  )
}
