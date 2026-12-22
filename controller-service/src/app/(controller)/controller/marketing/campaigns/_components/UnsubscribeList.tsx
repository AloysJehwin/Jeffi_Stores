'use client'

import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card, ErrorState, FormButton, FormField, ListBusy, Table, TableSkeleton, TextArea, TextInput, api, count, when, type Col } from '@/components/admin/kit'
import type { Suppression } from '@controller/lib/ecom-campaigns/suppression'
import { API, useLoad, useT } from './shared'

// i18n-keys: controller.marketing.campaigns.unsub.reasons.*
const REASONS = ['manual', 'unsubscribed', 'bounced', 'complaint'] as const

export default function UnsubscribeList({ canWrite }: { canWrite: boolean }) {
  const t = useT()
  const { showToast, showConfirm } = useToast()
  const [q, setQ] = useState('')
  const [offset, setOffset] = useState(0)
  const { data, error, loading, reload } = useLoad<{ rows: Suppression[]; total: number }>(`${API}/suppressions?q=${encodeURIComponent(q)}&limit=50&offset=${offset}`)
  const [values, setValues] = useState('')
  const [reason, setReason] = useState<string>('manual')
  const [saving, setSaving] = useState(false)

  async function add() {
    setSaving(true)
    const r = await api(`${API}/suppressions`, { method: 'POST', json: { values, reason } })
    setSaving(false)
    if (!r.ok) return showToast(r.data.error || t('campaigns.common.failed'), 'error')
    showToast(t('campaigns.unsub.added', { added: r.data.added, invalid: r.data.invalid?.length ?? 0 }), r.data.invalid?.length ? 'warning' : 'success')
    setValues('')
    reload()
  }

  async function remove(row: Suppression) {
    const ok = await showConfirm({ title: t('campaigns.unsub.removeTitle'), message: t('campaigns.unsub.removeBody', { value: row.value }), type: 'warning', confirmText: t('campaigns.unsub.remove') })
    if (!ok) return
    const r = await api(`${API}/suppressions?id=${row.id}`, { method: 'DELETE' })
    if (r.ok) reload()
    else showToast(r.data.error || t('campaigns.common.failed'), 'error')
  }

  const cols: Col<Suppression>[] = [
    { key: 'value', label: t('campaigns.unsub.value'), render: r => <span className="font-mono text-xs">{r.value}</span> },
    { key: 'channel', label: t('campaigns.unsub.channel'), render: r => t(`campaigns.unsub.kind.${r.channel}`), hideUnder: 'sm' },
    { key: 'reason', label: t('campaigns.unsub.reason'), render: r => t(`campaigns.unsub.reasons.${r.reason}`) },
    { key: 'source', label: t('campaigns.unsub.source'), render: r => r.source || '-', hideUnder: 'md' },
    { key: 'at', label: t('campaigns.unsub.at'), render: r => when(r.created_at), hideUnder: 'md' },
    {
      key: 'act',
      label: '',
      render: r =>
        canWrite ? (
          <button type="button" onClick={() => remove(r)} aria-label={t('campaigns.unsub.remove')} title={t('campaigns.unsub.remove')} className="inline-flex items-center justify-center max-md:h-11 max-md:w-11 text-foreground-muted hover:text-red-600">
            <Trash2 className="h-4 w-4" />
          </button>
        ) : null,
    },
  ]

  return (
    <div className="space-y-4">
      <p className="text-sm text-foreground-muted">{t('campaigns.unsub.intro')}</p>
      {canWrite && (
        <Card title={t('campaigns.unsub.addTitle')}>
          <div className="grid gap-3 md:grid-cols-[1fr_12rem_auto] md:items-end">
            <FormField label={t('campaigns.unsub.values')} hint={t('campaigns.unsub.valuesHint')}>
              <TextArea rows={2} value={values} onChange={e => setValues(e.target.value)} />
            </FormField>
            <FormField label={t('campaigns.unsub.reason')}>
              <AdminSelect value={reason} onChange={setReason} options={REASONS.map(r => ({ value: r, label: t(`campaigns.unsub.reasons.${r}`) }))} />
            </FormField>
            <FormButton type="button" pending={saving} disabled={!values.trim()} onClick={add}>
              {t('campaigns.unsub.add')}
            </FormButton>
          </div>
        </Card>
      )}
      <div className="max-w-sm">
        <TextInput placeholder={t('campaigns.unsub.search')} aria-label={t('campaigns.unsub.search')} value={q} onChange={e => (setQ(e.target.value), setOffset(0))} />
      </div>
      <ListBusy busy={loading} dim={!!data}>
        {loading && !data ? <TableSkeleton rows={6} cols={5} /> : error ? <ErrorState body={error} /> : (
          <div className="space-y-4">
            <Table rows={data?.rows ?? []} cols={cols} rowKey={r => r.id} empty={t('campaigns.unsub.empty')} pageSize={50} noun={t('campaigns.unsub.noun')} />
            {(data?.total ?? 0) > 50 && (
              <div className="flex items-center justify-end gap-2 text-xs text-foreground-muted">
                <span>{t('campaigns.common.range', { from: offset + 1, to: Math.min(offset + 50, data!.total), total: count(data!.total) })}</span>
                <FormButton type="button" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>{t('campaigns.common.prev')}</FormButton>
                <FormButton type="button" variant="secondary" disabled={offset + 50 >= data!.total} onClick={() => setOffset(offset + 50)}>{t('campaigns.common.next')}</FormButton>
              </div>
            )}
          </div>
        )}
      </ListBusy>
    </div>
  )
}
