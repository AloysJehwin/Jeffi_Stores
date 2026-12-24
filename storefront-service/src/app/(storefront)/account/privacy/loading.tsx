import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'
import { AccountHeader } from '@/components/visitor/skeletons/account'
import { studioSkeleton } from '@/components/visitor/skeletons/studio'

function PrivacySkeleton() {
  const t = useTranslations('common')
  return (
    <div className="bg-surface min-h-screen" role="status" aria-busy="true" aria-label={t('status.loading')}>
      <AccountHeader />
      <div className="container mx-auto px-4 pt-4 pb-10">
        <div className="ui-card bg-surface-elevated rounded-xl shadow-sm border border-border-default p-5 sm:p-6 max-w-2xl space-y-3">
          <Sk className="h-6 w-32" />
          <Sk className="h-4 w-full" />
          <Sk className="h-4 w-2/3" />
          <Sk className="h-9 w-44 mt-2" />
        </div>
      </div>
    </div>
  )
}

// The store's AI-designed account pages frame this one (renderAccountFrame).
export default async function Loading() {
  return (await studioSkeleton('account', <PrivacySkeleton />)) ?? <PrivacySkeleton />
}
