import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'

// i18n-keys: admin.customers.scenarios.statLabel.*
// i18n-keys: admin.customers.scenarios.steps.*

const card = 'rounded-xl border border-border-default bg-surface-elevated'
const caption = 'text-[10px] uppercase tracking-wide text-foreground-muted'

/** "Scenarios / …" breadcrumb; the current name shimmers unless given. */
export function ScenarioCrumbLoading({ current }: { current?: string }) {
  const t = useTranslations('admin.customers')
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="text-foreground-muted">{t('scenarios.crumb')}</span>
      <span className="text-foreground-muted">/</span>
      {current ? <span className="font-medium text-foreground">{current}</span> : <Sk className="h-4 w-40" />}
    </div>
  )
}

export function ScenarioDetailLoading() {
  const t = useTranslations('admin.customers')
  return (
    <div className="space-y-5 max-md:space-y-4" role="status" aria-busy="true" aria-label={t('scenarios.loading.scenario')}>
      <ScenarioCrumbLoading />
      <div className={`p-5 ${card}`}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <Sk className="h-7 w-56" />
            <Sk className="h-4 w-3/4" />
          </div>
          <Sk className="hidden h-control w-32 rounded-lg md:block" />
        </div>
        <div className="mt-4 rounded-lg border-s-2 border-accent-500 bg-surface-secondary p-3">
          <p className={`mb-1 ${caption}`}>{t('scenarios.whenFires')}</p>
          <Sk className="h-3.5 w-2/3" />
        </div>
        <div className="mt-4">
          <p className={`mb-2 ${caption}`}>{t('scenarios.defaultParams')}</p>
          <div className="space-y-2 rounded-lg bg-surface-secondary p-3">
            <Sk className="h-3 w-1/2" />
            <Sk className="h-3 w-2/5" />
            <Sk className="h-3 w-1/3" />
          </div>
        </div>
      </div>
      <div>
        <h2 className="mb-3 text-lg font-semibold text-foreground">{t('scenarios.usingScenario')}</h2>
        <div className="space-y-4">
          {[0, 1].map(i => (
            <div key={i} className={`space-y-3 p-5 ${card}`}>
              <div className="flex items-start justify-between gap-4">
                <Sk className="h-4 w-48" />
                <Sk className="size-control shrink-0 rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                {(['sent', 'opened', 'clicked', 'converted'] as const).map(l => (
                  <span key={l} className="flex items-center gap-1">
                    <span className="text-foreground-muted">{t(`scenarios.statLabel.${l}`)} </span>
                    <Sk className="h-3 w-10" />
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function NewScenarioLoading() {
  const t = useTranslations('admin.customers')
  return (
    <div className="space-y-5 max-md:space-y-4" role="status" aria-busy="true" aria-label={t('scenarios.loading.newScenario')}>
      <ScenarioCrumbLoading current={t('scenarios.newScenario')} />
      <div className={`p-5 ${card}`}>
        <div className="mb-1 flex items-center gap-2">
          {(['describe', 'reviewSql', 'dryRun', 'save'] as const).map((l, i) => (
            <div key={l} className="flex items-center gap-2">
              <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold ${i === 0 ? 'bg-accent-500 text-white' : 'bg-surface-secondary text-foreground-muted'}`}>{i + 1}</span>
              <span className={`text-xs font-medium ${i === 0 ? 'text-foreground' : 'text-foreground-muted'}`}>{t(`scenarios.steps.${l}`)}</span>
              {i < 3 && <span className="h-px w-6 bg-border-default" />}
            </div>
          ))}
        </div>
      </div>
      <div className={`space-y-4 p-5 ${card}`}>
        <div>
          <h2 className="text-lg font-bold text-foreground">{t('scenarios.describe.title')}</h2>
          <p className="mt-1 text-sm text-foreground-secondary">
            {t('scenarios.describe.intro')}
          </p>
        </div>
        <div>
          <p className="mb-1 block text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('scenarios.describe.label')}</p>
          <Sk className="h-28 rounded-lg" />
        </div>
      </div>
    </div>
  )
}
