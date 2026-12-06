import { useTranslations } from 'next-intl'
import { ScenarioCrumbLoading } from './_components/ScenarioLoading'

// Neutral: this boundary also shows on the way to a scenario or a new one (the list itself is a campaigns tab).
export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <div className="p-4 sm:p-6" role="status" aria-busy="true" aria-label={t('scenarios.loading.page')}>
      <ScenarioCrumbLoading />
    </div>
  )
}
