'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Download, Upload } from 'lucide-react'
import { Banner, Section, btnGhost, btnPrimary, count } from '@/components/admin/channels/ui'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { AjioFileMapping } from '@/lib/marketplace/ajio-stock-file'
import ColumnMapper, { localizedFields, type MapperField } from './ColumnMapper'
import { download, postForm } from './files'

const ENDPOINT = '/api/admin/ajio/stock/file'

interface Preview {
  fields: MapperField[]
  headers: string[]
  mapping: AjioFileMapping
  rows: number
  samples: Record<string, string>
}

/** Fills the AJIO inventory file with our stock; the seller uploads the copy on Seller Central. */
export default function AjioStockFile() {
  const canWrite = useCanWrite('ajio')
  const t = useTranslations('admin.marketing')
  const toast = useActionToast()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [mapping, setMapping] = useState<AjioFileMapping>({})
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const choose = async (f: File) => {
    setFile(f)
    setPreview(null)
    setDone(null)
    setError(null)
    const form = new FormData()
    form.set('file', f)
    setBusy(true)
    const r = await postForm<Preview>(ENDPOINT, form)
    setBusy(false)
    if (!r.ok) return setError(r.data.error || t('marketplace.stockFile.readFailed'))
    setPreview(r.data)
    setMapping(r.data.mapping)
  }

  const fill = async () => {
    if (!file) return
    const form = new FormData()
    form.set('file', file)
    form.set('mapping', JSON.stringify(mapping))
    form.set('fill', '1')
    setBusy(true)
    const r = await download(ENDPOINT, { body: form, failed: t('marketplace.common.requestFailed') })
    setBusy(false)
    if (!r.ok) return toast.error(r.error || t('marketplace.stockFile.fillFailed'))
    const n = (h: string) => Number(r.headers?.get(h) ?? 0)
    const text = [
      t('marketplace.stockFile.filled', { count: count(n('x-ajio-filled')) }),
      n('x-ajio-unmatched') ? t('marketplace.stockFile.unchanged', { count: count(n('x-ajio-unmatched')) }) : null,
      n('x-ajio-no-discount') ? t('marketplace.stockFile.noDiscount', { count: count(n('x-ajio-no-discount')) }) : null,
    ]
      .filter(Boolean)
      .join(', ')
    setDone(t('marketplace.stockFile.done', { summary: text }))
  }

  return (
    <Section title={t('marketplace.stockFile.title')}>
      <div className="space-y-3">
        <p className="text-xs text-foreground-muted">{t('marketplace.stockFile.intro')}</p>
        {!canWrite ? (
          <p className="text-sm text-foreground-muted">{t('marketplace.stockFile.needsAccess')}</p>
        ) : (
          <>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => input.current?.click()}>
              <Upload className="h-4 w-4" /> {t('marketplace.common.chooseFile')}
            </button>
            <input
              ref={input}
              type="file"
              accept=".xlsx"
              aria-label={t('marketplace.stockFile.inputLabel')}
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void choose(f)
              }}
            />
          </>
        )}
        {error && <Banner ok={false}>{error}</Banner>}
        {done && <Banner ok>{done}</Banner>}
        {file && preview && (
          <div className="space-y-3">
            <p className="text-sm text-foreground">{t('marketplace.common.fileRows', { file: file.name, rows: count(preview.rows) })}</p>
            <ColumnMapper fields={localizedFields(t, 'ajioStock', preview.fields)} headers={preview.headers} value={mapping} onChange={setMapping} samples={preview.samples} disabled={busy} />
            <button type="button" className={btnPrimary} disabled={busy || !mapping.sku || !(mapping.quantity || mapping.discount)} onClick={fill}>
              <Download className="h-4 w-4" /> {busy ? t('marketplace.common.working') : t('marketplace.stockFile.download')}
            </button>
          </div>
        )}
      </div>
    </Section>
  )
}
