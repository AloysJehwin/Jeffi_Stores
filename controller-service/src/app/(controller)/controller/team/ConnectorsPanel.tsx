import { useTranslations } from 'next-intl'
import { Card } from '@/components/admin/kit/layout'
import { Badge } from '@/components/admin/kit/core'
import type { ConnectorStatus } from '@controller/lib/team-access/connectors/types'
import { targetName } from './team-text'

// grants, notes and setup are lib/team-access/connectors' own runbook words, shown as sent.
export default function ConnectorsPanel({ statuses }: { statuses: ConnectorStatus[] }) {
  const t = useTranslations('controller.console')
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {statuses.map(s => (
        <Card key={s.id} title={s.label} action={<Badge tone={s.configured ? 'green' : 'amber'}>{s.configured ? t('team.connectors.configured') : t('team.connectors.notConfigured')}</Badge>}>
          <div className="space-y-3 text-sm">
            <p className="text-foreground-muted">{s.grants}</p>
            {s.notes?.map(n => (
              <p key={n} className="text-xs text-foreground-muted">
                {n}
              </p>
            ))}
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('team.connectors.targets')}</p>
              {s.targets.length ? (
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {s.targets.map(target => (
                    <li key={target.id} className="min-w-0 break-all rounded-md bg-surface-secondary px-2 py-0.5 text-xs text-foreground">
                      {targetName(t, target.id, target.label)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-foreground-muted">{t('team.connectors.noTargets')}</p>
              )}
            </div>
            {s.missing.length > 0 && (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('team.connectors.missing')}</p>
                <p className="mt-1 flex flex-wrap gap-1.5">
                  {s.missing.map(m => (
                    <code dir="ltr" key={m} className="min-w-0 break-all rounded bg-surface-secondary px-1.5 py-0.5 text-xs text-foreground">
                      {m}
                    </code>
                  ))}
                </p>
              </div>
            )}
            {s.setup.length > 0 && (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('team.connectors.setup')}</p>
                <ol className="mt-1 list-decimal space-y-1 break-words ps-5 text-foreground">
                  {s.setup.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </Card>
      ))}
    </div>
  )
}
