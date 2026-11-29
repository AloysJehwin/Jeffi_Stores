import { Card } from '@/components/admin/kit/layout'
import { Badge } from '@/components/admin/kit/core'
import type { ConnectorStatus } from '@controller/lib/team-access/connectors/types'

export default function ConnectorsPanel({ statuses }: { statuses: ConnectorStatus[] }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {statuses.map(s => (
        <Card key={s.id} title={s.label} action={<Badge tone={s.configured ? 'green' : 'amber'}>{s.configured ? 'Configured' : 'Not configured'}</Badge>}>
          <div className="space-y-3 text-sm">
            <p className="text-foreground-muted">{s.grants}</p>
            {s.notes?.map(n => (
              <p key={n} className="text-xs text-foreground-muted">
                {n}
              </p>
            ))}
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">Grantable targets</p>
              {s.targets.length ? (
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {s.targets.map(t => (
                    <li key={t.id} className="rounded-md bg-surface-secondary px-2 py-0.5 text-xs text-foreground">
                      {t.label}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-foreground-muted">None allowlisted.</p>
              )}
            </div>
            {s.missing.length > 0 && (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">Missing settings</p>
                <p className="mt-1 flex flex-wrap gap-1.5">
                  {s.missing.map(m => (
                    <code key={m} className="rounded bg-surface-secondary px-1.5 py-0.5 text-xs text-foreground">
                      {m}
                    </code>
                  ))}
                </p>
              </div>
            )}
            {s.setup.length > 0 && (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">Setup</p>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-foreground">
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
