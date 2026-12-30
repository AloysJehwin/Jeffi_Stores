'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { FlaskConical } from 'lucide-react'
import { Card, CardTable, FormButton, api, count, type Col } from '@/components/admin/kit'
import type { ChannelReach, DryRun } from '@controller/lib/ecom-campaigns/engine'
import { API } from './shared'

export default function DryRunPanel({ id }: { id: string }) {
  const t = useTranslations('controller.marketing')
  const [busy, setBusy] = useState(false)
  const [run, setRun] = useState<DryRun | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function go() {
    setBusy(true)
    setError(null)
    const r = await api<{ dryRun: DryRun }>(`${API}/${id}/dry-run`)
    setBusy(false)
    if (r.ok) setRun(r.data.dryRun)
    else setError(r.data.error || t('campaigns.common.failed'))
  }

  const cols: Col<ChannelReach>[] = [
    { key: 'channel', label: t('campaigns.dry.channel'), render: r => t(`campaigns.channels.${r.channel}`) },
    { key: 'eligible', label: t('campaigns.dry.eligible'), render: r => count(r.eligible), num: true },
    { key: 'reachable', label: t('campaigns.dry.reachable'), render: r => count(r.reachable), num: true, hideUnder: 'sm' },
    { key: 'out', label: t('campaigns.dry.optedOut'), render: r => count(r.opted_out), num: true, hideUnder: 'md' },
    { key: 'consent', label: t('campaigns.dry.noConsent'), render: r => count(r.no_consent), num: true, hideUnder: 'md' },
    { key: 'supp', label: t('campaigns.dry.suppressed'), render: r => count(r.suppressed), num: true, hideUnder: 'md' },
    { key: 'held', label: t('campaigns.dry.held'), render: r => count(r.held), num: true, hideUnder: 'md' },
    { key: 'dups', label: t('campaigns.dry.duplicates'), render: r => count(r.duplicates), num: true, hideUnder: 'lg' },
    ...(run?.first.some(r => r.coupon > 0) ? [{ key: 'coupon', label: t('campaigns.dry.coupon'), render: (r: ChannelReach) => count(r.coupon), num: true, hideUnder: 'lg' as const }] : []),
    { key: 'already', label: t('campaigns.dry.already'), render: r => count(r.already), num: true, hideUnder: 'lg' },
  ]

  return (
    <Card
      title={t('campaigns.dry.title')}
      hint={t('campaigns.dry.hint')}
      action={
        <FormButton type="button" variant="secondary" icon={FlaskConical} pending={busy} onClick={go}>
          {t('campaigns.dry.run')}
        </FormButton>
      }
    >
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!run && !error && <p className="text-sm text-foreground-muted">{t('campaigns.dry.idle')}</p>}
      {run && (
        <div className="space-y-3">
          {run.problems.map(p => <p key={p} className="text-sm text-red-600">{p}</p>)}
          {Object.values(run.blocked).map(b => <p key={b} className="text-sm text-amber-600">{b}</p>)}
          {run.quietNow && <p className="text-sm text-amber-600">{t('campaigns.dry.quietNow')}</p>}
          <CardTable rows={run.first} cols={cols} rowKey={r => r.channel} empty={t('campaigns.dry.noAudience')} />
          {run.first.some(r => r.held > 0) && <p className="text-xs text-foreground-muted">{t('campaigns.dry.heldHint')}</p>}
          <p className="text-xs text-foreground-muted">{t('campaigns.dry.duration', { minutes: run.minutes })}{run.days ? ` ${t('campaigns.dry.days', { n: run.days })}` : ''}</p>
          {run.preview.email?.html && (
            <div>
              <p className="mb-1 text-xs font-medium text-foreground-muted">
                {t('campaigns.dry.previewFor', { name: run.sample ?? t('campaigns.dry.sampleContact') })} · {run.preview.email.subject}
              </p>
              <iframe title={t('campaigns.step.preview')} sandbox="" srcDoc={`<div style="font-family:system-ui,sans-serif;font-size:15px;color:#111827;padding:12px">${run.preview.email.html}</div>`} className="h-72 w-full rounded-lg border border-border-default bg-white" />
            </div>
          )}
          {(['whatsapp', 'sms'] as const).map(c =>
            run.preview[c]?.variables ? (
              <p key={c} className="text-xs text-foreground-muted">
                <span className="font-medium text-foreground">{t(`campaigns.channels.${c}`)}</span>{' '}
                {Object.entries(run.preview[c]!.variables!).map(([k, v]) => `{{${k}}} = ${v}`).join(' · ')}
              </p>
            ) : null
          )}
        </div>
      )}
    </Card>
  )
}
