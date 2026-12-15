'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Eye } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AdminSelect from '@/components/admin/AdminSelect'
import { Banner, Card, FileButton, FormButton, FormField, SegmentedControl, TextInput, api } from '@/components/admin/kit'
import type { DatasetPreview } from '@controller/lib/ecom-campaigns/datasets'
import { DATASET_SOURCES, PLATFORM_KINDS, type DatasetSource, type Mapping, type PlatformKind } from '@controller/lib/ecom-campaigns/types'
import MappingEditor from './_components/MappingEditor'
import PreviewPanel from './_components/PreviewPanel'
import { API, HOME, useLoad } from './_components/shared'

type Meta = { platform: { lists: { id: string; name: string; row_count: number }[] }; sheet: { connected: boolean; serviceAccountEmail: string | null } }

// i18n-keys: controller.marketing.campaigns.sources.*
// i18n-keys: controller.marketing.campaigns.platformKinds.*
export default function DatasetNewClient() {
  const t = useTranslations('controller.marketing')
  const router = useRouter()
  const { showToast } = useToast()
  const canWrite = useCanWrite('marketing')
  const meta = useLoad<Meta>(`${API}/datasets`)
  const [source, setSource] = useState<DatasetSource>('upload')
  const [name, setName] = useState('')
  const [file, setFile] = useState<File | undefined>()
  const [sheetUrl, setSheetUrl] = useState('')
  const [sheetTitle, setSheetTitle] = useState('')
  const [kind, setKind] = useState<PlatformKind>('owners')
  const [listId, setListId] = useState('')
  const [columns, setColumns] = useState('Name, Email, Phone, Company, City, Tags')
  const [consent, setConsent] = useState<'unknown' | 'opted_in'>('unknown')
  const [mapping, setMapping] = useState<Mapping | null>(null)
  const [preview, setPreview] = useState<DatasetPreview | null>(null)
  const [busy, setBusy] = useState<'preview' | 'create' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reset = () => (setPreview(null), setMapping(null), setError(null))

  function payload(map: Mapping | null): { body?: FormData; json?: unknown } {
    if (source === 'upload') {
      const f = new FormData()
      if (file) f.append('file', file)
      f.append('name', name)
      f.append('mapping', JSON.stringify(map))
      f.append('default_consent', consent)
      return { body: f }
    }
    const base = { name, mapping: map, default_consent: consent }
    if (source === 'google_sheet') return { json: { ...base, source, sheetUrl, sheetTitle: sheetTitle || null } }
    if (source === 'platform') return { json: { ...base, source, kind, listId: kind === 'outreach' ? listId || null : null } }
    return { json: { ...base, source, columns: columns.split(',').map(c => c.trim()).filter(Boolean) } }
  }

  async function runPreview(map: Mapping | null = mapping, chosen?: File) {
    if (source === 'upload' && !(chosen ?? file)) return
    setBusy('preview')
    setError(null)
    const req = payload(map)
    if (chosen && req.body) req.body.set('file', chosen)
    const r = await api<{ preview: DatasetPreview }>(`${API}/datasets/preview`, { method: 'POST', ...req })
    setBusy(null)
    if (!r.ok) return setError(r.data.error || t('campaigns.common.failed'))
    setPreview(r.data.preview)
    setMapping(r.data.preview.mapping)
    if (r.data.preview.sheetTitle && !sheetTitle) setSheetTitle(r.data.preview.sheetTitle)
  }

  async function create() {
    setBusy('create')
    setError(null)
    const r = await api<{ dataset: { id: string }; sync: { total: number } }>(`${API}/datasets`, { method: 'POST', ...payload(mapping) })
    setBusy(null)
    if (!r.ok) return setError(r.data.error || t('campaigns.common.failed'))
    showToast(t('campaigns.data.created', { total: r.data.sync?.total ?? 0 }), 'success')
    router.push(`${HOME}/data/${r.data.dataset.id}`)
  }

  const lists = meta.data?.platform.lists ?? []
  const sheet = meta.data?.sheet
  const ready = !!name.trim() && (source === 'upload' ? !!file : source === 'google_sheet' ? !!sheetUrl.trim() : source === 'platform' ? kind !== 'outreach' || !!listId : true)

  return (
    <div className="space-y-4">
      <Card title={t('campaigns.dataNew.source')}>
        <div className="space-y-4">
          <SegmentedControl ariaLabel={t('campaigns.dataNew.source')} value={source} options={DATASET_SOURCES.map(s => ({ value: s, label: t(`campaigns.sources.${s}`) }))} onChange={s => (setSource(s), reset())} />
          <FormField label={t('campaigns.dataNew.name')} required>
            <TextInput value={name} onChange={e => setName(e.target.value)} placeholder={t('campaigns.dataNew.namePlaceholder')} />
          </FormField>

          {source === 'upload' && (
            <FormField label={t('campaigns.dataNew.file')} hint={t('campaigns.dataNew.fileHint')}>
              <FileButton aria-label={t('campaigns.dataNew.file')} label={t('campaigns.dataNew.chooseFile')} accept=".csv,.xlsx,.xls,text/csv" showName onFile={f => { setFile(f); reset(); if (f) runPreview(null, f) }} />
            </FormField>
          )}

          {source === 'google_sheet' && (
            <>
              {sheet && !sheet.connected && <Banner ok={false}>{t('campaigns.dataNew.sheetNotConnected')}</Banner>}
              {sheet?.serviceAccountEmail && <p className="text-xs text-foreground-muted">{t('campaigns.dataNew.shareWith', { email: sheet.serviceAccountEmail })}</p>}
              <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
                <FormField label={t('campaigns.dataNew.sheetUrl')}>
                  <TextInput value={sheetUrl} onChange={e => (setSheetUrl(e.target.value), reset())} placeholder={'https://docs.google.com/spreadsheets/d/...'} />
                </FormField>
                <FormField label={t('campaigns.dataNew.sheetTab')}>
                  {preview?.tabs?.length ? (
                    <AdminSelect value={sheetTitle} onChange={v => (setSheetTitle(v), setPreview(null), setMapping(null))} options={preview.tabs.map(tab => ({ value: tab, label: tab }))} />
                  ) : (
                    <TextInput value={sheetTitle} onChange={e => setSheetTitle(e.target.value)} placeholder={t('campaigns.dataNew.firstTab')} />
                  )}
                </FormField>
              </div>
              <p className="text-xs text-foreground-muted">{t('campaigns.dataNew.sheetSync')}</p>
            </>
          )}

          {source === 'platform' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t('campaigns.dataNew.platformKind')}>
                <AdminSelect value={kind} onChange={v => (setKind(v as PlatformKind), reset())} options={PLATFORM_KINDS.map(k => ({ value: k, label: t(`campaigns.platformKinds.${k}`) }))} />
              </FormField>
              {kind === 'outreach' && (
                <FormField label={t('campaigns.dataNew.outreachList')}>
                  <AdminSelect value={listId} placeholder={t('campaigns.dataNew.pickList')} onChange={v => (setListId(v), reset())} options={lists.map(l => ({ value: l.id, label: l.name, hint: String(l.row_count) }))} />
                </FormField>
              )}
            </div>
          )}

          {source === 'manual' && (
            <FormField label={t('campaigns.dataNew.columns')} hint={t('campaigns.dataNew.columnsHint')}>
              <TextInput value={columns} onChange={e => setColumns(e.target.value)} />
            </FormField>
          )}

          <FormField label={t('campaigns.dataNew.consent')} hint={t('campaigns.dataNew.consentHint')}>
            <SegmentedControl ariaLabel={t('campaigns.dataNew.consent')} value={consent} onChange={setConsent} options={[{ value: 'unknown', label: t('campaigns.consent.unknown') }, { value: 'opted_in', label: t('campaigns.consent.opted_in') }]} />
          </FormField>
        </div>
      </Card>

      {source !== 'manual' && source !== 'upload' && !preview && (
        <FormButton type="button" variant="secondary" icon={Eye} pending={busy === 'preview'} disabled={!ready} onClick={() => runPreview(null)}>
          {t('campaigns.dataNew.preview')}
        </FormButton>
      )}
      {error && <Banner ok={false}>{error}</Banner>}

      {preview && mapping && (
        <Card
          title={t('campaigns.dataNew.mapping')}
          hint={t('campaigns.dataNew.mappingHint')}
          action={
            <FormButton type="button" variant="secondary" icon={Eye} pending={busy === 'preview'} onClick={() => runPreview(mapping)}>
              {t('campaigns.dataNew.refresh')}
            </FormButton>
          }
        >
          <div className="space-y-4">
            <MappingEditor headers={preview.headers} mapping={mapping} onChange={setMapping} />
            <PreviewPanel preview={preview} />
          </div>
        </Card>
      )}

      {canWrite && (
        <div className="flex justify-end gap-2">
          <FormButton type="button" variant="secondary" onClick={() => router.push(`${HOME}?tab=data`)}>
            {t('campaigns.common.cancel')}
          </FormButton>
          <FormButton type="button" pending={busy === 'create'} disabled={!ready || (source !== 'manual' && !preview)} onClick={create}>
            {t('campaigns.dataNew.create')}
          </FormButton>
        </div>
      )}
    </div>
  )
}
