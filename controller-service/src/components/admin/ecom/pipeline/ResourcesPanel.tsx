import { useTranslations } from 'next-intl'

function Res({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="text-[11px] uppercase tracking-wide text-foreground-muted">{label}</dt>
      <dd className="text-xs font-mono text-foreground mt-0.5 break-all">{value || '—'}</dd>
    </div>
  )
}

/** What the run has created so far (created_resources, the rollback record). */
export function ResourcesPanel({
  res,
  tenant,
}: {
  res: Record<string, any>
  tenant: { rds_endpoint: string | null; s3_bucket: string | null }
}) {
  const t = useTranslations('controller.console')
  return (
    <section className="min-w-0 rounded-xl border border-border-default bg-surface-elevated overflow-hidden">
      <div className="px-4 sm:px-5 py-3.5 border-b border-border-default">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('pipeline.createdResources')}</h2>
      </div>
      <div className="p-4 sm:p-5">
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Res label={t('pipeline.resources.databaseEndpoint')} value={res.endpoint || tenant.rds_endpoint} wide />
          <Res label={t('pipeline.resources.dbInstance')} value={res.dbInstanceId ?? res.sharedDbHost} />
          <Res label={t('pipeline.resources.paramGroup')} value={res.paramGroup} />
          <Res label={t('pipeline.resources.s3Bucket')} value={res.bucket || tenant.s3_bucket} wide />
          <Res label={t('pipeline.resources.compute')} value={res.computeMode} />
          <Res label={t('pipeline.resources.servingIp')} value={res.ec2Target} />
          <Res
            label={t('pipeline.resources.servers')}
            wide
            value={
              res.nodeInstances && Object.keys(res.nodeInstances).length ? (
                <span className="flex flex-col gap-0.5">
                  {Object.entries(res.nodeInstances as Record<string, string>).map(([name, id]) => (
                    <span key={name}>
                      {name} · {id}
                    </span>
                  ))}
                </span>
              ) : (
                res.ec2InstanceId
              )
            }
          />
          <Res
            label={t('pipeline.resources.dnsHosts')}
            wide
            value={
              Array.isArray(res.dnsHosts) && res.dnsHosts.length ? (
                <span className="flex flex-col gap-0.5">
                  {res.dnsHosts.map((h: string) => (
                    <span key={h}>{h}</span>
                  ))}
                </span>
              ) : null
            }
          />
        </dl>
        <details className="mt-4">
          <summary className="text-xs text-foreground-muted cursor-pointer hover:text-foreground transition-colors max-md:relative max-md:hit-44">{t('pipeline.rawResources')}</summary>
          <pre dir="ltr" className="mt-2 text-[11px] whitespace-pre-wrap break-all bg-surface-secondary rounded-lg p-3 max-h-64 overflow-y-auto">
            {JSON.stringify(res, null, 2)}
          </pre>
        </details>
      </div>
    </section>
  )
}
