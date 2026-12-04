'use client'

import { useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { Banner, Section, btnGhost, btnPrimary, count } from '@/components/admin/channels/ui'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { AjioFileMapping } from '@/lib/marketplace/ajio-stock-file'
import ColumnMapper, { type MapperField } from './ColumnMapper'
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
    if (!r.ok) return setError(r.data.error || 'Could not read the file')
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
    const r = await download(ENDPOINT, { body: form })
    setBusy(false)
    if (!r.ok) return toast.error(r.error || 'Could not fill the file')
    const n = (h: string) => Number(r.headers?.get(h) ?? 0)
    const text = [
      `Filled ${count(n('x-ajio-filled'))} row(s)`,
      n('x-ajio-unmatched') ? `${count(n('x-ajio-unmatched'))} left unchanged (no mapped listing)` : null,
      n('x-ajio-no-discount') ? `${count(n('x-ajio-no-discount'))} without a discount (no MRP or price)` : null,
    ]
      .filter(Boolean)
      .join(', ')
    setDone(`${text}. Upload the downloaded copy on AJIO Seller Central.`)
  }

  return (
    <Section title="Update stock on AJIO">
      <div className="space-y-3">
        <p className="text-xs text-foreground-muted">
          AJIO has no stock API. Download the inventory file from AJIO Seller Central, choose it here, then upload the filled copy there. Only rows whose SKU is a mapped listing change.
        </p>
        {!canWrite ? (
          <p className="text-sm text-foreground-muted">Filling the file needs AJIO write access.</p>
        ) : (
          <>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => input.current?.click()}>
              <Upload className="h-4 w-4" /> Choose file
            </button>
            <input
              ref={input}
              type="file"
              accept=".xlsx"
              aria-label="AJIO inventory file"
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
            <p className="text-sm text-foreground">
              {file.name} · {count(preview.rows)} rows
            </p>
            <ColumnMapper fields={preview.fields} headers={preview.headers} value={mapping} onChange={setMapping} samples={preview.samples} disabled={busy} />
            <button type="button" className={btnPrimary} disabled={busy || !mapping.sku || !(mapping.quantity || mapping.discount)} onClick={fill}>
              <Download className="h-4 w-4" /> {busy ? 'Working…' : 'Download filled file'}
            </button>
          </div>
        )}
      </div>
    </Section>
  )
}
