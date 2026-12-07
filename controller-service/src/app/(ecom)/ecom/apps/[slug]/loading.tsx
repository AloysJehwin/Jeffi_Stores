import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <div className="bg-surface text-foreground" aria-busy="true" aria-label={t('apps.loading')}>
      <section className="w-full px-4 sm:px-6 lg:px-12 pt-6 pb-12 sm:pt-10 sm:pb-16">
        <nav className="mb-6 sm:mb-8 flex items-center text-sm text-foreground-muted">
          <span>{t('apps.title')}</span>
          <span className="mx-2">/</span>
          <Sk className="h-3.5 w-20" />
        </nav>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.6fr] items-start gap-10">
          <div className="min-w-0">
            <Sk className="h-16 w-16 sm:h-20 sm:w-20 rounded-full" />
            <Sk className="mt-6 h-3 w-24" />
            <Sk className="mt-3 h-12 w-72 max-w-full" />
            <Sk className="mt-4 h-6 w-5/6" />
            <Sk className="mt-3 h-4 w-2/3" />
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <span className="inline-flex min-h-12 items-center justify-center rounded-full ecom-accent-bg px-7 text-center text-sm font-display font-bold text-white">{t('apps.startStore')}</span>
              <span className="inline-flex min-h-12 items-center justify-center text-center text-sm font-display font-bold org-burgundy-text">{t('apps.allApps')}</span>
            </div>
          </div>
          <div className="min-w-0 rounded-3xl sm:rounded-[2rem] org-sand p-3 sm:p-6">
            <Sk className="h-[420px] sm:h-[650px] w-full rounded-2xl" />
          </div>
        </div>
      </section>
    </div>
  )
}
