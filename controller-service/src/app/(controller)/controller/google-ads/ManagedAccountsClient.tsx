'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { AlertCircle, RefreshCw, Unlink } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { formatCid, money } from '@/lib/google-ads/format'
import type { ManagedAccount } from '@controller/lib/google-ads/manager-view'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { GADS_COLUMNS, GADS_NUMERIC, gadsColumns } from './columns'

// Client accounts under the Jeffi manager account: the store each belongs to, status, spend over
// the last 30 days, and unlink.

const humanize = (s: string | null) => (s ? s.replace(/_/g, ' ').toLowerCase() : '-')

export default function ManagedAccountsClient({ managerId, configured }: { managerId: string | null; configured: boolean }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  // Google's enum, e.g. ENABLED. i18n-keys: controller.console.googleAds.status.*
  const statusText = (s: string | null) => (s && t.has(`googleAds.status.${s.toLowerCase()}`) ? t(`googleAds.status.${s.toLowerCase()}`) : humanize(s))
  const [accounts, setAccounts] = useState<ManagedAccount[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const toast = useActionToast()
  const setNotice = (msg: string | null) => msg && toast.success(msg)

  // Quiet (after an unlink): no busy refresh icon, and a failed answer keeps the list.
  const load = useCallback(async (quiet = false) => {
    if (!quiet) {
      setBusy('load')
      setError(null)
    }
    const r = await fetch('/api/admin/ecom/google-ads', { credentials: 'include' })
    const d = await r.json().catch(() => ({}))
    if (!quiet) setBusy(null)
    if (!r.ok) return quiet ? undefined : setError(d.error || t('googleAds.readError'))
    setAccounts(d.accounts ?? [])
  }, [t])

  useEffect(() => {
    if (configured) load()
  }, [configured, load])

  async function unlink(cid: string) {
    setBusy(cid)
    setNotice(null)
    const r = await fetch(`/api/admin/ecom/google-ads/${cid}`, { method: 'DELETE', credentials: 'include' })
    const d = await r.json().catch(() => ({}))
    setBusy(null)
    setConfirm(null)
    if (!r.ok) return setError(d.error || t('googleAds.unlinkError'))
    setNotice(d.disconnected?.length ? t('googleAds.unlinkedDisconnected', { cid: formatCid(cid), names: d.disconnected.map((s: any) => s.name).join(', ') }) : t('googleAds.unlinked', { cid: formatCid(cid) }))
    setAccounts(a => a?.filter(x => x.customerId !== cid) ?? a)
    load(true)
  }

  const total = (accounts ?? []).reduce((s, a) => s + (a.spend30d ?? 0), 0)
  return (
    <div className="p-4 sm:p-6 w-full space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t('nav.googleAds')}</h1>
          <p className="text-sm text-foreground-muted mt-1">
            {accounts
              ? t('googleAds.subtitleCounts', { id: managerId ? formatCid(managerId) : '', count: accounts.length, spent: money(total, 'INR') })
              : t('googleAds.subtitle', { id: managerId ? formatCid(managerId) : '' })}
          </p>
        </div>
        {configured && <IconButton icon={RefreshCw} label={t('googleAds.refresh')} busy={busy === 'load'} onClick={() => load()} />}
      </div>
      {!configured && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {t('googleAds.setup')}
        </p>
      )}
      {error && (
        <p className="text-sm text-red-600 dark:text-red-400 flex items-start gap-2 [overflow-wrap:anywhere]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
        </p>
      )}
      {configured && !accounts && !error && <LoadingTable columns={gadsColumns(t, GADS_COLUMNS)} numeric={gadsColumns(t, GADS_NUMERIC)} rows={5} />}
      {accounts && !accounts.length && (
        <div className="md:hidden rounded-xl border border-border-default bg-surface-elevated p-6 text-center text-sm text-foreground-muted">
          {t('googleAds.noAccounts')}
        </div>
      )}
      {accounts && !!accounts.length && (
        <div className="md:hidden space-y-2">
          {accounts.map(a => (
            <div key={a.customerId} className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground truncate" title={a.name || undefined}>{a.name || t('googleAds.unnamed')}</span>
                <span className="text-xs text-foreground-muted shrink-0">{formatCid(a.customerId)}</span>
              </div>
              <div className="text-xs text-foreground-muted truncate" title={a.stores.map(s => s.name).join(', ') || undefined}>
                {a.stores.length ? a.stores.map(s => s.name).join(', ') : t('googleAds.notConnected')}
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="capitalize text-foreground-muted">
                  {statusText(a.status)}
                  {a.linkStatus && a.linkStatus !== 'ACTIVE' ? t('googleAds.linkStatus', { status: statusText(a.linkStatus) }) : ''}
                </span>
                <span className="font-semibold text-foreground tabular-nums">
                  {a.spend30d == null ? (a.spendError ? t('googleAds.error') : '-') : money(a.spend30d, a.currency || 'INR')}
                </span>
              </div>
              <div className="flex justify-end pt-1">
                {confirm === a.customerId ? (
                  <span className="inline-flex items-center gap-2 text-xs">
                    {t(a.stores.length ? 'googleAds.confirmUnlinkStore' : 'googleAds.confirmUnlink')}
                    <button type="button" className="control-xs bg-red-600 text-white hover:bg-red-700" disabled={!!busy} onClick={() => unlink(a.customerId)}>
                      {t('googleAds.unlink')}
                    </button>
                    <button type="button" className="text-foreground-muted" onClick={() => setConfirm(null)}>
                      {tc('actions.cancel')}
                    </button>
                  </span>
                ) : (
                  <IconButton icon={Unlink} label={t('googleAds.unlinkFromManager')} variant="danger" busy={busy === a.customerId} onClick={() => setConfirm(a.customerId)} />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {accounts && (
        <div className="hidden md:block overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-foreground-muted border-b border-border-default">
                <th className="px-3 py-2">{t('googleAds.columns.account')}</th>
                <th className="px-3 py-2">{t('googleAds.columns.store')}</th>
                <th className="px-3 py-2">{t('googleAds.columns.status')}</th>
                <th className="px-3 py-2 text-right">{t('googleAds.columns.spend')}</th>
                <th className="px-3 py-2 text-right">{t('googleAds.columns.clicks')}</th>
                <th className="px-3 py-2 text-right">{t('googleAds.columns.conversions')}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {!accounts.length && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-foreground-muted">
                    {t('googleAds.noAccounts')}
                  </td>
                </tr>
              )}
              {accounts.map(a => (
                <tr key={a.customerId} className="border-t border-border-default/60">
                  <td className="px-3 py-2">
                    <span className="font-medium">{a.name || t('googleAds.unnamed')}</span> <span className="text-foreground-muted">{formatCid(a.customerId)}</span>
                    {a.testAccount && <span className="ml-1 text-xs text-foreground-muted">{t('googleAds.test')}</span>}
                  </td>
                  <td className="px-3 py-2">{a.stores.length ? a.stores.map(s => s.name).join(', ') : <span className="text-foreground-muted">{t('googleAds.notConnected')}</span>}</td>
                  <td className="px-3 py-2 capitalize">
                    {statusText(a.status)}
                    {a.linkStatus && a.linkStatus !== 'ACTIVE' ? t('googleAds.linkStatus', { status: statusText(a.linkStatus) }) : ''}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums" title={a.spendError ?? undefined}>
                    {a.spend30d == null ? (a.spendError ? t('googleAds.error') : '-') : money(a.spend30d, a.currency || 'INR')}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{a.clicks30d ?? '-'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{a.conversions30d == null ? '-' : Math.round(a.conversions30d * 10) / 10}</td>
                  <td className="px-3 py-2 text-right">
                    {confirm === a.customerId ? (
                      <span className="inline-flex items-center gap-2 text-xs">
                        {t(a.stores.length ? 'googleAds.confirmUnlinkStore' : 'googleAds.confirmUnlink')}
                        <button type="button" className="control-xs bg-red-600 text-white hover:bg-red-700" disabled={!!busy} onClick={() => unlink(a.customerId)}>
                          {t('googleAds.unlink')}
                        </button>
                        <button type="button" className="text-foreground-muted" onClick={() => setConfirm(null)}>
                          {tc('actions.cancel')}
                        </button>
                      </span>
                    ) : (
                      <IconButton icon={Unlink} label={t('googleAds.unlinkFromManager')} variant="danger" busy={busy === a.customerId} onClick={() => setConfirm(a.customerId)} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
