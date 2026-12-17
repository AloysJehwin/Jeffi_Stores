import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { FIRST_AFTER_HOURS, MAX_DRAFT_AGE_DAYS, MAX_REMINDERS, MIN_GAP_HOURS, SECOND_AFTER_HOURS } from '@controller/lib/onboarding-reminders/select'
import OnboardingRemindersClient from './OnboardingRemindersClient'

export const dynamic = 'force-dynamic'

// Marketing > Campaigns > Automatic > Unfinished sign-up reminders.
export default async function OnboardingRemindersPage() {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  return (
    <PageBody>
      <PageHeader
        title={t('campaigns.automatic.onboardingReminders.name')}
        description={t('campaigns.automatic.onboardingReminders.kind')}
        back={{ href: '/marketing/campaigns', label: t('campaigns.title') }}
      />
      <OnboardingRemindersClient schedule={{ first: FIRST_AFTER_HOURS, second: SECOND_AFTER_HOURS, gap: MIN_GAP_HOURS, cap: MAX_REMINDERS, days: MAX_DRAFT_AGE_DAYS }} />
    </PageBody>
  )
}
