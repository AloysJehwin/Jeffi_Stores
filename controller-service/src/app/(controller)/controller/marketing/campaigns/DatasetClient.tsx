'use client'

import { Fragment, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Check, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Banner, Card, ErrorState, FormButton, FormField, FormSkeleton, Kpi, SegmentedControl, TextInput, api, count, when } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { Contact, Dataset, Mapping } from '@controller/lib/ecom-campaigns/types'
import MappingEditor from './_components/MappingEditor'
import RowEditor, { draftOf, type RowDraft } from './_components/RowEditor'
import { API, HOME, useLoad } from './_components/shared'

const PAGE = 50
type Loaded = { dataset: Dataset; contacts: { rows: Contact[]; total: number } }

// i18n-keys: controller.marketing.campaigns.sources.*
// i18n-keys: controller.marketing.campaigns.consent.*
export default function DatasetClient({ id }: { id: string }) {
  const t = useTranslations('controller.marketing')
  const router = useRouter()
  const { showToast, showConfirm } = useToast()
  const canWrite = useCanWrite('marketing')
  const [q, setQ] = useState('')
  const [offset, setOffset] = useState(0)
  const [n, setN] = useState(0)
  const { data, error } = useLoad<Loaded>(`${API}/datasets/${id}?q=${encodeURIComponent(q)}&limit=${PAGE}&offset=${offset}&r=${n}`)
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [mapping, setMapping] = useState<Mapping | null>(null)
  const [name, setName] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const reload = () => setN(x => x + 1)

  if (error) return <ErrorState body={error} />
  if (!data) return <FormSkeleton sections={2} />
  const d = data.dataset
  const { rows, total } = data.contacts
  const customKeys = [...new Set(rows.flatMap(r => Object.keys(r.fields ?? {})))].slice(0, 12)

  async function patch(body: Record<string, unknown>, label: string) {
    setBusy(label)
    const r = await api(`${API}/datasets/${id}`, { method: 'PATCH', json: body })
    setBusy(null)
    if (!r.ok) {
      showToast(r.data.error || t('campaigns.common.failed'), 'error')
      return false
    }
    if (r.data.sync) showToast(t('campaigns.data.remapped', { total: r.data.sync.total }), 'success')
    reload()
    return true
  }

  async function sync() {
    setBusy('sync')
    const r = await api(`${API}/datasets/${id}/sync`, { method: 'POST' })
    setBusy(null)
    if (!r.ok) return showToast(r.data.error || t('campaigns.common.failed'), 'error')
    showToast(t('campaigns.data.synced', { total: r.data.sync?.total ?? 0 }), r.data.sync?.error ? 'warning' : 'success')
    reload()
  }

  async function saveRow(contactId: string | null, v: RowDraft) {
    const r = await api(`${API}/datasets/${id}/rows`, { method: contactId ? 'PATCH' : 'POST', json: contactId ? { id: contactId, ...v } : v })
    if (!r.ok) {
      showToast(r.data.error || t('campaigns.common.failed'), 'error')
      return false
    }
    reload()
    return true
  }

  async function removeRow(c: Contact) {
    const ok = await showConfirm({ title: t('campaigns.rows.removeTitle'), message: t('campaigns.rows.removeBody', { who: c.email || c.phone || '' }), confirmText: t('campaigns.rows.remove'), type: 'danger' })
    if (!ok) return
    const r = await api(`${API}/datasets/${id}/rows?row=${c.id}`, { method: 'DELETE' })
    if (r.ok) reload()
    else showToast(r.data.error || t('campaigns.common.failed'), 'error')
  }

  async function remove() {
    const ok = await showConfirm({ title: t('campaigns.data.deleteTitle'), message: t('campaigns.data.deleteBody', { name: d.name, rows: d.row_count }), confirmText: t('campaigns.data.delete'), type: 'danger' })
    if (!ok) return
    const r = await api(`${API}/datasets/${id}`, { method: 'DELETE' })
    if (r.ok) router.push(`${HOME}?tab=data`)
    else showToast(r.data.error || t('campaigns.common.failed'), 'error')
  }

  const syncs = d.source === 'google_sheet' || d.source === 'platform'
  const last = d.last_sync
  return (
    <div className="space-y-4">
      <WidgetArea area="console.marketing.campaigns.dataset.kpis">
        <Kpi key="rows" label={t('campaigns.data.rows')} value={count(d.row_count)} />
        <Kpi key="source" label={t('campaigns.data.source')} value={t(`campaigns.sources.${d.source}`)} sub={d.source_ref.sheetTitle || d.source_ref.fileName || undefined} />
        <Kpi key="last_synced" label={t('campaigns.data.lastSynced')} value={when(d.last_synced_at)} sub={last ? t('campaigns.data.syncSummary', { inserted: last.inserted, updated: last.updated, removed: last.removed, invalid: last.invalid }) : undefined} />
      </WidgetArea>
      {last?.error && <Banner ok={false}>{t('campaigns.data.lastError', { error: last.error })}</Banner>}

      {canWrite && (
        <Card title={t('campaigns.data.settings')}>
          <div className="grid gap-4 md:grid-cols-2">
            <FormField label={t('campaigns.dataNew.name')}>
              <div className="flex gap-2">
                <TextInput value={name ?? d.name} onChange={e => setName(e.target.value)} />
                {name !== null && name.trim() && name !== d.name && (
                  <FormButton type="button" pending={busy === 'name'} onClick={async () => (await patch({ name }, 'name')) && setName(null)}>{t('campaigns.rows.save')}</FormButton>
                )}
              </div>
            </FormField>
            <FormField label={t('campaigns.dataNew.consent')} hint={t('campaigns.dataNew.consentHint')}>
              <SegmentedControl ariaLabel={t('campaigns.dataNew.consent')} value={d.default_consent} onChange={v => patch({ default_consent: v }, 'consent')} options={[{ value: 'unknown', label: t('campaigns.consent.unknown') }, { value: 'opted_in', label: t('campaigns.consent.opted_in') }]} />
            </FormField>
            {syncs && (
              <FormField label={t('campaigns.data.autoSync')} hint={t('campaigns.data.autoSyncHint')}>
                <SegmentedControl ariaLabel={t('campaigns.data.autoSync')} value={d.auto_sync ? 'on' : 'off'} onChange={v => patch({ auto_sync: v === 'on' }, 'auto')} options={[{ value: 'on', label: t('campaigns.common.on') }, { value: 'off', label: t('campaigns.common.off') }]} />
              </FormField>
            )}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {syncs && <FormButton type="button" variant="secondary" icon={RefreshCw} pending={busy === 'sync'} onClick={sync}>{t('campaigns.data.syncNow')}</FormButton>}
            <FormButton type="button" variant="secondary" icon={Trash2} onClick={remove}>{t('campaigns.data.delete')}</FormButton>
          </div>
        </Card>
      )}

      {d.source !== 'manual' && d.columns.length > 0 && (
        <Card
          title={t('campaigns.dataNew.mapping')}
          hint={t('campaigns.data.mappingHint')}
          action={canWrite && mapping ? (
            <FormButton type="button" pending={busy === 'mapping'} onClick={async () => (await patch({ mapping }, 'mapping')) && setMapping(null)}>{t('campaigns.data.applyMapping')}</FormButton>
          ) : undefined}
        >
          <MappingEditor headers={d.columns} mapping={mapping ?? d.mapping} onChange={setMapping} disabled={!canWrite} />
        </Card>
      )}

      <Card
        title={t('campaigns.rows.title')}
        hint={t('campaigns.rows.hint')}
        action={canWrite && editing !== 'new' ? <FormButton type="button" variant="secondary" icon={Plus} onClick={() => setEditing('new')}>{t('campaigns.rows.add')}</FormButton> : undefined}
      >
        <div className="space-y-3">
          {editing === 'new' && <RowEditor initial={draftOf(null)} customKeys={customKeys} onSave={v => saveRow(null, v)} onCancel={() => setEditing(null)} />}
          <div className="max-w-sm">
            <TextInput placeholder={t('campaigns.rows.search')} aria-label={t('campaigns.rows.search')} value={q} onChange={e => (setQ(e.target.value), setOffset(0))} />
          </div>
          {rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-foreground-muted">{q ? t('campaigns.rows.noMatch') : t('campaigns.rows.empty')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border-default text-start text-xs text-foreground-muted">
                    <th className="py-2 pe-3 font-medium">{t('campaigns.fields.name')}</th>
                    <th className="py-2 pe-3 font-medium">{t('campaigns.fields.email')}</th>
                    <th className="py-2 pe-3 font-medium">{t('campaigns.fields.phone')}</th>
                    <th className="hidden py-2 pe-3 font-medium md:table-cell">{t('campaigns.fields.company')}</th>
                    <th className="hidden py-2 pe-3 font-medium lg:table-cell">{t('campaigns.fields.tags')}</th>
                    <th className="py-2 pe-3 font-medium">{t('campaigns.fields.consent')}</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(c => (
                    <Fragment key={c.id}>
                      <tr className="border-b border-border-default/60">
                        <td className="py-2 pe-3 text-foreground">{c.name || '-'}{c.manual && <span className="ms-1 text-xs text-foreground-muted">({t('campaigns.rows.manual')})</span>}</td>
                        <td className="py-2 pe-3"><Valid value={c.email} ok={c.email_valid} /></td>
                        <td className="py-2 pe-3"><Valid value={c.phone} ok={c.phone_valid} /></td>
                        <td className="hidden py-2 pe-3 md:table-cell">{c.company || '-'}</td>
                        <td className="hidden py-2 pe-3 text-xs lg:table-cell">{c.tags.join(', ') || '-'}</td>
                        <td className="py-2 pe-3 text-xs">{t(`campaigns.consent.${c.consent}`)}</td>
                        <td className="py-2 text-end">
                          {canWrite && (
                            <span className="inline-flex gap-2 max-md:gap-0">
                              <button type="button" onClick={() => setEditing(editing === c.id ? null : c.id)} aria-label={t('campaigns.rows.edit')} title={t('campaigns.rows.edit')} className="inline-flex items-center justify-center max-md:h-11 max-md:w-11 text-foreground-muted hover:text-foreground"><Pencil className="h-4 w-4" /></button>
                              <button type="button" onClick={() => removeRow(c)} aria-label={t('campaigns.rows.remove')} title={t('campaigns.rows.remove')} className="inline-flex items-center justify-center max-md:h-11 max-md:w-11 text-foreground-muted hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                            </span>
                          )}
                        </td>
                      </tr>
                      {editing === c.id && (
                        <tr>
                          <td colSpan={7} className="py-2">
                            <RowEditor initial={draftOf(c)} customKeys={customKeys} onSave={v => saveRow(c.id, v)} onCancel={() => setEditing(null)} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {total > PAGE && (
            <div className="flex items-center justify-end gap-2 text-xs text-foreground-muted">
              <span>{t('campaigns.common.range', { from: offset + 1, to: Math.min(offset + PAGE, total), total: count(total) })}</span>
              <FormButton type="button" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t('campaigns.common.prev')}</FormButton>
              <FormButton type="button" variant="secondary" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>{t('campaigns.common.next')}</FormButton>
            </div>
          )}
        </div>
      </Card>
    </div>
  )
}

function Valid({ value, ok }: { value: string | null; ok: boolean }) {
  if (!value) return <span className="text-foreground-muted">-</span>
  return (
    <span className="inline-flex items-center gap-1 font-mono text-xs">
      {value}
      {ok ? <Check className="h-3.5 w-3.5 text-green-600" /> : <X className="h-3.5 w-3.5 text-red-500" />}
    </span>
  )
}
