import { Sparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PageHeader } from '@/components/admin/kit/layout'
import { Sk } from '@/components/admin/kit/skeleton'
import { ToolCardsSkeleton } from '../_components/AgentLoadingParts'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto" role="status" aria-busy="true" aria-label={t('agent.proposed.loadingLabel')}>
      <div className="mb-4">
        <PageHeader
          title={t('agent.proposed.title')}
          media={<Sparkles className="w-5 h-5 shrink-0 text-accent-500" />}
          actions={
            <>
              <Sk className="h-control-sm w-32 rounded-lg" />
              <Sk className="h-control w-8 rounded-lg" />
            </>
          }
        />
      </div>
      <p className="text-xs text-foreground-muted mb-4">
        {t.rich('agent.proposed.intro', { b: c => <strong>{c}</strong> })}
      </p>
      <ToolCardsSkeleton />
    </div>
  )
}
