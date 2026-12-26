'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card, PageBody, PageHeader } from '@/components/admin/kit/layout'
import { btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import type { PendingDevice } from '@/lib/auth/api-tokens'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

type Preset = 'read' | 'all' | 'custom'
const TTL_HOURS = [1, 12, 24]
const TTL_DAYS = 7

// Approving a CLI login acts on the admin's own identity: the token never exceeds their grant.
export default function AuthorizeClient({
  initialCode,
  pending,
  scopeHint,
  customScopes,
  ttlHint,
}: {
  initialCode: string
  pending: PendingDevice | null
  scopeHint: '' | Preset
  customScopes: string
  ttlHint: string
}) {
  const t = useTranslations('admin.core')
  const { when } = useStoreKpiFormats()
  const ttlOptions = [
    ...TTL_HOURS.map(count => ({ value: `${count}h`, label: t('cli.ttl.hours', { count }) })),
    { value: `${TTL_DAYS}d`, label: t('cli.ttl.days', { count: TTL_DAYS }) },
  ]
  const [code, setCode] = useState(initialCode)
  const [preset, setPreset] = useState<Preset>(scopeHint || 'read')
  const [custom, setCustom] = useState(customScopes)
  const [ttl, setTtl] = useState(ttlHint || '12h')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<null | { status: 'approved' | 'denied'; expiresAt?: string; scopes?: string[] }>(null)
  const [error, setError] = useState('')

  async function decide(decision: 'approve' | 'deny') {
    setBusy(true)
    setError('')
    const scopes = preset === 'custom' ? custom.split(/[\s,]+/).filter(Boolean) : preset
    const r = await fetch('/api/admin/cli/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-requested-with': 'fetch' },
      body: JSON.stringify({ user_code: code, decision, scopes, ttl }),
    })
    const data = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return setError(data.error || t('cli.failedHttp', { status: String(r.status) }))
    setDone({ status: data.status, expiresAt: data.expires_at, scopes: data.scopes })
  }

  const tile = (on: boolean) =>
    `flex h-full cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm transition-colors ${
      on ? 'border-accent-500/50 bg-accent-500/10' : 'border-border-default hover:bg-surface-secondary'
    }`

  const details = pending ? (
    <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
      <dt className="text-foreground-muted">{t('cli.details.client')}</dt>
      <dd className="min-w-0 break-words text-foreground">{pending.clientName || 'jeffi CLI'}</dd>
      {pending.clientIp && (
        <>
          <dt className="text-foreground-muted">{t('cli.details.from')}</dt>
          <dd className="min-w-0 break-all font-mono text-foreground">{pending.clientIp}</dd>
        </>
      )}
      {pending.userAgent && (
        <>
          <dt className="text-foreground-muted">{t('cli.details.agent')}</dt>
          <dd className="min-w-0 break-words text-xs text-foreground">{pending.userAgent}</dd>
        </>
      )}
      <dt className="text-foreground-muted">{t('cli.details.requested')}</dt>
      <dd className="text-foreground">{when(pending.createdAt)}</dd>
      <dt className="text-foreground-muted">{t('cli.details.expires')}</dt>
      <dd className="text-foreground">{when(pending.expiresAt)}</dd>
    </dl>
  ) : (
    <p className="text-sm text-foreground-muted">
      {initialCode ? t('cli.details.noRequest') : t('cli.details.enterCode')}
    </p>
  )

  return (
    <PageBody>
      <PageHeader title={t('cli.title')} description={t('cli.description')} />
      {done ? (
        <Card>
          {done.status === 'approved' ? (
            <div className="space-y-2 text-sm text-foreground">
              <p className="font-semibold">{t('cli.done.approved')}</p>
              <p className="text-foreground-muted">
                {done.scopes?.includes('*')
                  ? t('cli.done.untilAll', { date: when(done.expiresAt) })
                  : t('cli.done.untilScopes', { count: done.scopes?.length ?? 0, date: when(done.expiresAt) })}
              </p>
            </div>
          ) : (
            <p className="text-sm text-foreground">{t('cli.done.denied')}</p>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-3">
          <div className="min-w-0 space-y-5 max-md:space-y-4 lg:col-span-2">
            <Card title={t('cli.code.title')}>
              <label className="block text-sm">
                <span className="block text-foreground-muted">{t('cli.code.label')}</span>
                <input
                  className={`${inputCls} mt-1 max-w-xs font-mono text-lg tracking-widest uppercase`}
                  value={code}
                  onChange={e => setCode(e.target.value)}
                  placeholder="XXXX-XXXX" // i18n-ignore
                  maxLength={9}
                  autoComplete="off"
                />
              </label>
            </Card>

            <Card title={t('cli.access.title')}>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {(
                  [
                    ['read', t('cli.access.read.label'), t('cli.access.read.hint')],
                    ['all', t('cli.access.all.label'), t('cli.access.all.hint')],
                    ['custom', t('cli.access.custom.label'), t('cli.access.custom.hint')],
                  ] as const
                ).map(([id, label, hint]) => (
                  <label key={id} className={tile(preset === id)}>
                    <input type="radio" name="preset" checked={preset === id} onChange={() => setPreset(id)} className="mt-1" />
                    <span>
                      <span className="font-medium text-foreground">{label}</span>
                      <span className="block text-xs text-foreground-muted">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              {preset === 'custom' && ( // i18n-ignore
                <input className={`${inputCls} mt-3 font-mono`} value={custom} onChange={e => setCustom(e.target.value)} placeholder="products:write orders:read" />
              )}
            </Card>

            <Card title={t('cli.validFor')}>
              <AdminSelect
                className="max-w-xs"
                value={ttl}
                onChange={setTtl}
                options={ttlOptions}
              />
            </Card>

            {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={busy || !code} onClick={() => decide('approve')}>
                {t('cli.approve')}
              </button>
              <button type="button" className={btnGhost} disabled={busy || !code} onClick={() => decide('deny')}>
                {t('cli.deny')}
              </button>
            </div>
          </div>

          <div className="min-w-0 space-y-5 max-md:space-y-4">
            <Card title={t('cli.request')}>{details}</Card>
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
      )}
    </PageBody>
  )
}
