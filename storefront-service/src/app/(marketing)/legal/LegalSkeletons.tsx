import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'

// Loading screen for /return-policy, which redirects to a policy. /legal pages render whole for crawlers.

function DownloadIcon() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3" />
    </svg>
  )
}

function ContactSupport({ text, className }: { text: string; className: string }) {
  const t = useTranslations('marketing.legal')
  return (
    <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-6 text-center">
      <p className={className}>{text}</p>
      <span className="inline-flex items-center gap-2 min-h-11 sm:min-h-0 bg-primary-500 text-white px-6 py-2.5 rounded-lg font-semibold text-sm">
        {t('contactSupport')}
      </span>
    </div>
  )
}

export function LegalDocSkeleton() {
  const t = useTranslations('marketing.legal')
  return (
    <div className="bg-surface min-h-screen" role="status" aria-busy="true" aria-label={t('loadingOne')}>
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
          <span className="text-xs text-accent-500 font-semibold inline-flex items-center gap-1 mb-3">
            <svg className="w-3 h-3 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            {t('back')}
          </span>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="min-w-0 flex-1">
              <Sk className="h-9 md:h-10 w-72 max-w-full mb-2" />
              <Sk className="h-4 w-96 max-w-full" />
              <p className="flex items-center gap-1 text-foreground-muted text-xs mt-1">
                {t('lastUpdatedLabel')} <Sk className="inline-block h-3 w-20" />
              </p>
            </div>
            <span className="shrink-0 inline-flex items-center justify-center gap-2 max-sm:w-full min-h-11 sm:min-h-0 bg-primary-500 text-white px-4 py-2 rounded-lg font-semibold text-sm">
              <DownloadIcon />
              {t('downloadPdf')}
            </span>
          </div>
        </div>
      </div>
      <div className="container mx-auto px-4 py-8 md:py-12">
        <div className="max-w-6xl mx-auto space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-6">
              <Sk className="h-5 md:h-6 w-48 mb-3" />
              <div className="space-y-2">
                <Sk className="h-4 w-full" />
                <Sk className="h-4 w-11/12" />
                <Sk className="h-4 w-3/4" />
              </div>
            </div>
          ))}
          <ContactSupport text={t('questions')} className="text-xs text-foreground-muted mb-3" />
        </div>
      </div>
    </div>
  )
}
