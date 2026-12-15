'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Database, RefreshCw } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { EmptyState, ErrorState, FormButton, Table, TableSkeleton, api, count, when, type Col } from '@/components/admin/kit'
import type { Dataset } from '@controller/lib/ecom-campaigns/types'
import { API, HOME, useLoad, useT } from './shared'

type Row = Dataset & { valid_email: number; valid_phone: number; opted_out: number }

export default function DatasetList({ canWrite }: { canWrite: boolean }) {
  const t = useT()
  const { showToast } = useToast()
  const { data, error, loading, reload } = useLoad<{ datasets: Row[]; sheet: { connected: boolean; serviceAccountEmail: string | null } }>(`${API}/datasets`)
  const [syncing, setSyncing] = useState<string | null>(null)

  async function sync(id: string) {
    setSyncing(id)
    const r = await api(`${API}/datasets/${id}/sync`, { method: 'POST' })
    setSyncing(null)
    if (r.ok) {
      showToast(t('campaigns.data.synced', { total: r.data.sync?.total ?? 0 }), 'success')
      reload()
    } else showToast(r.data.error || t('campaigns.common.failed'), 'error')
  }

  if (loading && !data) return <TableSkeleton rows={6} cols={6} />
  if (error) return <ErrorState body={error} />
  const rows = data?.datasets ?? []
  if (!rows.length)
    return (
      <EmptyState
        icon={<Database className="h-5 w-5" />}
        title={t('campaigns.data.emptyTitle')}
        body={t('campaigns.data.emptyBody')}
        action={canWrite ? { label: t('campaigns.data.new'), href: `${HOME}/data/new` } : undefined}
      />
    )
  const cols: Col<Row>[] = [
    { key: 'name', label: t('campaigns.data.name'), render: r => <Link href={`${HOME}/data/${r.id}`} className="font-medium text-foreground hover:text-accent-600">{r.name}</Link>, sort: r => r.name, wrap: true },
    { key: 'source', label: t('campaigns.data.source'), render: r => t(`campaigns.sources.${r.source}`), hideUnder: 'sm' },
    { key: 'rows', label: t('campaigns.data.rows'), render: r => count(r.row_count), sort: r => r.row_count, num: true },
    { key: 'email', label: t('campaigns.data.validEmail'), render: r => count(r.valid_email), num: true, hideUnder: 'md' },
    { key: 'phone', label: t('campaigns.data.validPhone'), render: r => count(r.valid_phone), num: true, hideUnder: 'md' },
    { key: 'out', label: t('campaigns.data.optedOut'), render: r => count(r.opted_out), num: true, hideUnder: 'lg' },
    {
      key: 'synced',
      label: t('campaigns.data.lastSynced'),
      render: r => (
        <span title={r.last_sync?.error ?? undefined} className={r.last_sync?.error ? 'text-red-600' : ''}>
          {r.last_sync?.error ? t('campaigns.data.syncFailed') : when(r.last_synced_at)}
        </span>
      ),
      hideUnder: 'sm',
    },
    {
      key: 'act',
      label: '',
      render: r =>
        canWrite && (r.source === 'google_sheet' || r.source === 'platform') ? (
          <FormButton type="button" variant="secondary" icon={RefreshCw} pending={syncing === r.id} onClick={() => sync(r.id)}>
            {t('campaigns.data.syncNow')}
          </FormButton>
        ) : null,
    },
  ]
  return (
    <div className="space-y-3">
      {data?.sheet && !data.sheet.connected && <p className="text-xs text-foreground-muted">{t('campaigns.data.sheetsNotConnected')}</p>}
      <Table rows={rows} cols={cols} rowKey={r => r.id} noun={t('campaigns.data.noun')} />
    </div>
  )
}
