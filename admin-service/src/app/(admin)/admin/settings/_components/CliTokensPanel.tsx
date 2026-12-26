'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Card } from '@/components/admin/kit/layout'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { Badge } from '@/components/admin/kit/core'
import { EmptyState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { useConfirm } from '@/contexts/ConfirmContext'
import IconButton from '@/components/ui/IconButton'
import { ACTION_ICONS } from '@/components/admin/action-icons'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

interface TokenRow {
  id: string
  kind: 'cli' | 'extension' | 'service_account'
  status: string
  scopes: string[]
  clientName: string | null
  clientIp: string | null
  prefix: string | null
  createdAt: string
  expiresAt: string | null
  revokedAt: string | null
  lastUsedAt: string | null
  holder: string | null
  mine: boolean
  live: boolean
}

// Settings → CLI & tokens: your `jeffi login` and extension tokens; the store's owner also sees everyone's
// and the service-account keys. Revoking acts on the member's own credentials (owners: anyone's).
export default function CliTokensPanel({ owner }: { owner: boolean }) {
  const tk = useTranslations('admin.core')
  const { when } = useStoreKpiFormats()
  const [rows, setRows] = useState<TokenRow[] | null>(null)
  const [all, setAll] = useState(owner)
  const [error, setError] = useState('')
  const toast = useActionToast()
  const confirm = useConfirm()

  const load = useCallback(async () => {
    setError('')
    const r = await fetch(`/api/admin/cli/tokens${all ? '?all=1' : ''}`, { credentials: 'include' })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) return setError(data.error || tk('settings.cli.loadFailed', { status: r.status }))
    setRows(data.tokens ?? [])
  }, [all, tk])

  useEffect(() => {
    void load()
  }, [load])
  // A live refresh swaps the rows quietly; a failed answer keeps them and the banner as they are.
  const allRef = useRef(all)
  allRef.current = all
  useLiveRefresh(async () => {
    const was = all
    const r = await fetch(`/api/admin/cli/tokens${was ? '?all=1' : ''}`, { credentials: 'include' }).catch(() => null)
    const data = r?.ok ? await r.json().catch(() => null) : null
    if (data && allRef.current === was) setRows(data.tokens ?? [])
  })

  async function revoke(t: TokenRow) {
    const ok = await confirm({
      message: t.kind !== 'service_account'
        ? tk('settings.cli.confirmToken')
        : t.holder != null
          ? tk('settings.cli.confirmHolderKey', { holder: t.holder })
          : tk('settings.cli.confirmServiceKey'),
      variant: 'danger',
      confirmLabel: tk('settings.cli.revoke'),
    })
    if (!ok) return
    const r = await fetch(`/api/admin/cli/tokens/${t.id}`, { method: 'DELETE', headers: { 'x-requested-with': 'fetch' } })
    const data = await r.json().catch(() => ({}))
    toast.result({ ok: r.ok, data }, { success: tk('settings.cli.revoked') })
    if (r.ok) void load()
  }

  const live = rows?.filter(r => r.live) ?? []
  const past = rows?.filter(r => !r.live) ?? []

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
      <Card
        title={tk('settings.tabs.cli')}
        hint={
          <>
            {tk.rich('settings.cli.hint', { code: chunks => <code dir="ltr" className="font-mono">{chunks}</code> })}
          </>
        }
        action={
          owner ? (
            <label className="flex items-center gap-2 text-xs text-foreground-muted">
              <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />
              {tk('settings.cli.everyones')}
            </label>
          ) : undefined
        }
        flush
      >
        {/* i18n-keys: admin.core.settings.cli.kinds.* */}
        {error ? (
          <p className="[overflow-wrap:anywhere] px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-red-500">{error}</p>
        ) : !rows ? (
          <LoadingTable bare rows={4} columns={[tk('settings.cli.columns.token'), tk('settings.cli.columns.access'), tk('settings.cli.columns.lastUsed'), tk('settings.cli.columns.expires'), '']} />
        ) : rows.length === 0 ? (
          <EmptyState bare title={tk('settings.cli.emptyTitle')} body={tk('settings.cli.emptyBody')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-stack w-full text-sm">
              <thead>
                <tr className="text-start text-xs text-foreground-muted border-b border-border-default">
                  <th className="px-4 sm:px-5 py-2 font-medium">{tk('settings.cli.columns.token')}</th>
                  {all && <th className="px-3 py-2 font-medium">{tk('settings.cli.columns.holder')}</th>}
                  <th className="px-3 py-2 font-medium">{tk('settings.cli.columns.access')}</th>
                  <th className="px-3 py-2 font-medium">{tk('settings.cli.columns.lastUsed')}</th>
                  <th className="px-3 py-2 font-medium">{tk('settings.cli.columns.expires')}</th>
                  <th className="w-px px-4 sm:px-5 py-2" />
                </tr>
              </thead>
              <tbody>
                {[...live, ...past].map(t => (
                  <tr key={t.id} className={`border-b border-border-default last:border-0 ${t.live ? '' : 'opacity-60'}`}>
                    <td className="px-4 sm:px-5 py-2">
                      <div className="flex items-center gap-2">
                        <Badge tone={t.kind === 'service_account' ? 'blue' : 'muted'}>{tk(`settings.cli.kinds.${t.kind === 'service_account' ? 'serviceAccount' : t.kind}`)}</Badge>
                        <span className="font-mono text-xs text-foreground-secondary">{t.prefix}…</span>
                      </div>
                      <div className="mt-0.5 text-xs text-foreground-muted">
                        {t.clientName || '-'}
                        {t.clientIp ? ` · ${t.clientIp}` : ''} · {tk('settings.cli.created', { when: when(t.createdAt) })}
                      </div>
                    </td>
                    {all && <td data-label={tk('settings.cli.columns.holder')} className="px-3 py-2 text-foreground">{t.holder ?? '-'}{t.mine ? ` ${tk('team.you')}` : ''}</td>}
                    <td data-label={tk('settings.cli.columns.access')} className="px-3 py-2 text-foreground-secondary">{t.scopes.includes('*') ? tk('settings.cli.everything') : tk('settings.cli.scopeCount', { count: t.scopes.length })}</td>
                    <td data-label={tk('settings.cli.columns.lastUsed')} className="px-3 py-2 text-foreground-secondary">{when(t.lastUsedAt)}</td>
                    <td data-label={tk('settings.cli.columns.expires')} className="px-3 py-2 text-foreground-secondary">{t.revokedAt ? tk('settings.cli.revokedWhen', { when: when(t.revokedAt) }) : t.expiresAt ? when(t.expiresAt) : tk('settings.cli.never')}</td>
                    <td className="w-px px-4 sm:px-5 py-2 text-end">
                      {t.live && (t.mine || owner) && (
                        <IconButton icon={ACTION_ICONS.revoke.icon} label={tk('settings.cli.revoke')} variant="danger" size="sm" onClick={() => revoke(t)} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
