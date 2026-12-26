'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Download, FileUp, Upload } from 'lucide-react'
import { Banner, Section, api, btnGhost, btnPrimary, count } from '@/components/admin/channels/ui'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { consoleApiBase } from '@/lib/marketplace/channels'
import ColumnMapper, { localizedFields, type MapperField } from './ColumnMapper'
import { download, postForm } from './files'

interface Kind {
  kind: string
  direction: 'in' | 'out'
  fields: MapperField[]
}

interface Preview {
  headers: string[]
  mapping: Record<string, string | null>
  problems: string[]
  rows: number
  samples: Record<string, string>
  ready?: number
  errors?: string[]
}

// i18n-keys: admin.marketing.marketplace.channelFiles.kinds.*
/** One file of a channel's portal: choose it, check the columns, then read it in or download it filled. */
function FileKind({ channel, kind, canWrite }: { channel: string; kind: Kind; canWrite: boolean }) {
  const t = useTranslations('admin.marketing')
  const toast = useActionToast()
  const input = useRef<HTMLInputElement>(null)
  const url = `${consoleApiBase(channel)}/files/${kind.kind}`
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [mapping, setMapping] = useState<Record<string, string | null>>({})
  const [done, setDone] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const base = `marketplace.channelFiles.kinds.${kind.kind}`
  const own = (k: string, fallback: string) => (t.has(`${base}.${k}`) ? t(`${base}.${k}`) : fallback)
  const title = own('title', kind.kind.replace(/_/g, ' '))

  const send = async (f: File, map: Record<string, string | null> | null, commit: boolean) => {
    const form = new FormData()
    form.set('file', f)
    if (map) form.set('mapping', JSON.stringify(map))
    if (commit) form.set('commit', '1')
    return form
  }

  const choose = async (f: File) => {
    setFile(f)
    setPreview(null)
    setDone(null)
    setFailed(null)
    setError(null)
    setBusy(true)
    const r = await postForm<Preview>(url, await send(f, null, false))
    setBusy(false)
    if (!r.ok) return setError(r.data.error || t('marketplace.channelFiles.readFailed'))
    setPreview(r.data)
    setMapping(r.data.mapping ?? {})
  }

  const recheck = async (next: Record<string, string | null>) => {
    setMapping(next)
    if (!file || kind.direction === 'out') return
    const r = await postForm<Preview>(url, await send(file, next, false))
    if (r.ok) setPreview(r.data)
  }

  const go = async () => {
    if (!file) return
    setBusy(true)
    if (kind.direction === 'out') {
      const r = await download(url, { body: await send(file, mapping, true), failed: t('marketplace.common.requestFailed') })
      setBusy(false)
      if (!r.ok) return toast.error(r.error || t('marketplace.channelFiles.fillFailed'))
      const counts = JSON.parse(r.headers?.get('x-file-counts') || '{}') as { filled?: number; unmatched?: number; aboveMrp?: string[] }
      setDone(
        [
          t('marketplace.channelFiles.filled', { count: count(counts.filled ?? 0) }),
          counts.unmatched ? t('marketplace.channelFiles.unmatched', { count: count(counts.unmatched) }) : null,
          counts.aboveMrp?.length ? t('marketplace.channelFiles.aboveMrp', { skus: counts.aboveMrp.slice(0, 5).join(', ') }) : null,
        ]
          .filter(Boolean)
          .join(' ')
      )
      return
    }
    const r = await postForm<{ imported?: number; unchanged?: number; failed?: number; pending?: number; marked?: number; error?: string | null }>(url, await send(file, mapping, true))
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.channelFiles.readFailed'))
    // Records that failed or still wait are said in red, with the first reason.
    if (r.data.failed || r.data.pending) {
      return setFailed(
        [t('marketplace.channelFiles.importFailed', { imported: count(r.data.imported ?? 0), failed: count(r.data.failed ?? 0), pending: count(r.data.pending ?? 0) }), r.data.error].filter(Boolean).join(' ')
      )
    }
    setDone(
      r.data.marked != null
        ? t('marketplace.channelFiles.marked', { count: count(r.data.marked) })
        : t('marketplace.channelFiles.imported', { imported: count(r.data.imported ?? 0), unchanged: count(r.data.unchanged ?? 0), failed: count(r.data.failed ?? 0) })
    )
  }

  const ready = !!preview && !preview.problems.length && (kind.direction === 'out' || (preview.ready ?? 0) > 0)
  return (
    <div data-card="" className="space-y-3 rounded-xl border border-border-default p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium text-foreground">
          <FileUp className="h-4 w-4" /> {title}
        </p>
        {canWrite && (
          <button type="button" className={btnGhost} disabled={busy} onClick={() => input.current?.click()}>
            <Upload className="h-4 w-4" /> {t('marketplace.common.chooseFile')}
          </button>
        )}
      </div>
      <p className="text-xs text-foreground-muted">{own('intro', '')}</p>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xls,.csv"
        aria-label={title}
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void choose(f)
        }}
      />
      {error && <Banner ok={false}>{error}</Banner>}
      {done && <Banner ok>{done}</Banner>}
      {failed && <Banner ok={false}>{failed}</Banner>}
      {file && preview && (
        <div className="space-y-3">
          <p className="text-sm text-foreground">{t('marketplace.common.fileRows', { file: file.name, rows: count(preview.rows) })}</p>
          {kind.fields.length > 0 && (
            <ColumnMapper fields={localizedFields(t, `channelFiles.${kind.kind}`, kind.fields)} headers={preview.headers} value={mapping} onChange={v => void recheck(v)} samples={preview.samples} disabled={busy} />
          )}
          {preview.problems.length > 0 && <Banner ok={false}>{preview.problems.join(' ')}</Banner>}
          {!!preview.errors?.length && (
            <ul className="list-disc space-y-1 ps-5 text-xs text-foreground-secondary">
              {preview.errors.slice(0, 10).map(e => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <button type="button" className={btnPrimary} disabled={busy || !ready} onClick={go}>
            {kind.direction === 'out' ? <Download className="h-4 w-4" /> : <FileUp className="h-4 w-4" />}
            {busy
              ? t('marketplace.common.working')
              : kind.direction === 'out'
                ? t('marketplace.channelFiles.download')
                : t('marketplace.channelFiles.read', { count: count(preview.ready ?? 0) })}
          </button>
        </div>
      )}
    </div>
  )
}

/** The files a channel takes from its seller portal, as its kit lists them. */
export default function ChannelFilesPanel({ channel }: { channel: string }) {
  const t = useTranslations('admin.marketing')
  const canWrite = useCanWrite(channel)
  const [kinds, setKinds] = useState<Kind[] | null>(null)
  const [leftOut, setLeftOut] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    api<{ kinds: Kind[]; leftOut?: number }>(`${consoleApiBase(channel)}/files`).then(r => {
      if (!live) return
      if (r.ok) {
        setKinds(r.data.kinds)
        setLeftOut(r.data.leftOut ?? 0)
      } else setError(r.data.error || t('marketplace.common.requestFailed'))
    })
    return () => {
      live = false
    }
  }, [channel, t])

  return (
    <Section title={t('marketplace.channelFiles.title')}>
      <div className="space-y-3">
        {!canWrite && <p className="text-sm text-foreground-muted">{t('marketplace.channelFiles.needsAccess')}</p>}
        {error && <Banner ok={false}>{error}</Banner>}
        {leftOut > 0 && <Banner ok={false}>{t('marketplace.channelFiles.leftOut', { count: count(leftOut) })}</Banner>}
        {kinds?.map(k => (
          <FileKind key={k.kind} channel={channel} kind={k} canWrite={canWrite} />
        ))}
      </div>
    </Section>
  )
}
