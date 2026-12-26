import { useTranslations } from 'next-intl'
import { Card } from '@/components/admin/kit/layout'
import { LoadingFacts, PageLoading, Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.core')
  const access = [
    [t('cli.access.read.label'), t('cli.access.read.hint')],
    [t('cli.access.all.label'), t('cli.access.all.hint')],
    [t('cli.access.custom.label'), t('cli.access.custom.hint')],
  ]
  return (
    <PageLoading
      title={t('cli.title')}
      description={t('cli.description')}
    >
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-5 max-md:space-y-4 lg:col-span-2">
          <Card title={t('cli.code.title')}>
            <p className="text-sm text-foreground-muted">{t('cli.code.label')}</p>
            <Sk className="mt-1 h-control max-w-xs rounded-lg" />
          </Card>
          <Card title={t('cli.access.title')}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {access.map(([label, hint]) => (
                <div key={label} className="flex h-full items-start gap-2 rounded-lg border border-border-default p-3 text-sm">
                  <Sk className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full" />
                  <span>
                    <span className="font-medium text-foreground">{label}</span>
                    <span className="block text-xs text-foreground-muted">{hint}</span>
                  </span>
                </div>
              ))}
            </div>
          </Card>
          <Card title={t('cli.validFor')}>
            <Sk className="h-control max-w-xs rounded-lg" />
          </Card>
          <div className="flex flex-wrap gap-2">
            <Sk className="h-control w-24 rounded-lg" />
            <Sk className="h-control w-20 rounded-lg" />
          </div>
        </div>
        <div className="min-w-0 space-y-5 max-md:space-y-4">
          <Card title={t('cli.request')}>
            <LoadingFacts labels={[t('cli.details.client'), t('cli.details.from'), t('cli.details.agent'), t('cli.details.requested'), t('cli.details.expires')]} />
          </Card>
          <Card title={t('cli.after.title')}>
            <ul className="list-disc space-y-1.5 ps-4 text-sm text-foreground-muted">
              <li>{t('cli.after.signsIn')}</li>
              <li>
                {t.rich('cli.after.check', { command: 'jeffi whoami', code: chunks => <code dir="ltr" className="font-mono text-foreground">{chunks}</code> })}
              </li>
              <li>{t('cli.after.revoke')}</li>
            </ul>
          </Card>
        </div>
      </div>
    </PageLoading>
  )
}
