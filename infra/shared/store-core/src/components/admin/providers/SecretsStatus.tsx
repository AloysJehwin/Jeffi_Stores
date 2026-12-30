import { Check, CircleHelp, Minus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { SecretGroup, SecretRow } from './model'
import { Panel } from './parts'

// Flagship only: which secret names the providers read and whether each is set. Never a value.

// Each group is named under providers.secrets.groups.
// i18n-keys: admin.kit.providers.secrets.groups.*
const GROUPS: { id: SecretGroup; store: string }[] = [
  { id: 'ai', store: 'jeffi/ai-gateway/production' },
  { id: 'messaging', store: 'jeffi/production' },
  { id: 'calling', store: 'jeffi/production' },
  { id: 'voice', store: 'jeffi/production' },
]

export default function SecretsStatus({ secrets }: { secrets: SecretRow[] }) {
  const t = useTranslations('admin.kit')
  const set = secrets.filter(s => s.present).length
  const unknown = secrets.some(s => s.unknown)
  return (
    <Panel
      id="providers-secrets"
      title={t('providers.secrets.title')}
      description={t('providers.secrets.description')}
      actions={
        secrets.length > 0 && (
          <span className={`text-xs tabular-nums ${set === secrets.length ? 'text-foreground-muted' : 'text-amber-700 dark:text-amber-400'}`}>
            {unknown ? t('providers.secrets.countUnreachable', { set, total: secrets.length }) : t('providers.secrets.count', { set, total: secrets.length })}
          </span>
        )
      }
    >
      {!secrets.length ? (
        <p className="text-sm text-foreground-muted">{t('providers.secrets.none')}</p>
      ) : (
        <div className="space-y-4">
          {GROUPS.map(g => {
            const rows = secrets.filter(s => s.group === g.id)
            if (!rows.length) return null
            return (
              <div key={g.id}>
                <div className="mb-1.5 flex items-baseline justify-between gap-2">
                  <h4 className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{t(`providers.secrets.groups.${g.id}`)}</h4>
                  <span className="truncate font-mono text-[11px] text-foreground-muted">{g.store}</span>
                </div>
                <ul aria-label={t('providers.secrets.groupAria', { group: t(`providers.secrets.groups.${g.id}`) })} className="divide-y divide-border-default rounded-lg border border-border-default">
                  {rows.map(s => (
                    <li key={s.name} className="flex items-center justify-between gap-3 px-3 py-1.5">
                      <span className={`min-w-0 truncate font-mono text-xs ${s.present ? 'text-foreground' : 'text-foreground-muted'}`}>{s.name}</span>
                      {s.unknown ? (
                        <span title={t('providers.secrets.unknownHint')} className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-foreground-muted">
                          <CircleHelp aria-hidden className="h-3 w-3" />
                          {t('providers.secrets.unknown')}
                        </span>
                      ) : s.present ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-green-700 dark:text-green-400">
                          <Check aria-hidden className="h-3 w-3" />
                          {t('providers.secrets.set')}
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                          <Minus aria-hidden className="h-3 w-3" />
                          {t('providers.secrets.missing')}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      )}
    </Panel>
  )
}
