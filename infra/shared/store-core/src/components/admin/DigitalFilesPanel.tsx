'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Trash2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { badgeCls } from '@/components/admin/kit/tones'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'

interface VaultFile {
  id: string
  kind: string
  status: string
  downloadable: boolean
  display_name: string
  mime_type: string
  size_bytes: string
  created_at: string
  draft_id?: string | null
}

interface Props {
  productId: string
  /** Editing a draft: uploads, removals and toggles stay in it until publish. */
  draftId?: string | null
}

const ACCEPT =
  '.mp4,.webm,.mov,.mp3,.m4a,.wav,.pdf,.png,.jpg,.jpeg,.webp,.zip,.epub'
const KINDS = ['video', 'audio', 'pdf', 'image', 'other']

function fmtBytes(n: number): string {
  if (!n) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`
}

export default function DigitalFilesPanel({ productId, draftId = null }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('vault')
  const [files, setFiles] = useState<VaultFile[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const base = `/api/admin/products/${productId}/files${draftId ? `?draft=${draftId}` : ''}`
  const join = (extra: string) => `${base}${base.includes('?') ? '&' : '?'}${extra}`

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const res = await fetch(base)
      const data = await res.json()
      if (res.ok) setFiles(data.files || [])
    } catch {
      /* keep what is shown */
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [base])

  useEffect(() => {
    void load()
  }, [load])
  useLiveRefresh(() => void load(true))

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (inputRef.current) inputRef.current.value = ''
    if (!file) return
    setBusy(true)
    try {
      const resv = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reserve',
          display_name: file.name,
          mime_type: file.type,
          declared_bytes: file.size,
        }),
      })
      const rd = await resv.json()
      if (!resv.ok) throw new Error(rd.error || t('digitalFiles.reservationFailed'))

      const put = await fetch(rd.upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': rd.mime_type },
        body: file,
      })
      if (!put.ok) throw new Error(t('digitalFiles.uploadFailed'))

      const comp = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'complete', session_id: rd.session_id }),
      })
      const cd = await comp.json()
      if (!comp.ok) throw new Error(cd.error || t('digitalFiles.finaliseFailed'))
      showToast(draftId ? t('digitalFiles.addedToDraft') : t('digitalFiles.uploaded'), 'success')
      await load(true)
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('digitalFiles.uploadFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function toggleDownloadable(f: VaultFile) {
    const next = !f.downloadable
    setFiles(prev => prev.map(x => (x.id === f.id ? { ...x, downloadable: next } : x)))
    const res = await fetch(base, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_id: f.id, downloadable: next }),
    })
    if (!res.ok) {
      setFiles(prev => prev.map(x => (x.id === f.id ? { ...x, downloadable: !next } : x)))
      showToast(t('digitalFiles.couldNotUpdate'), 'error')
    }
  }

  async function remove(f: VaultFile) {
    if (
      !(await confirm({
        title: t('digitalFiles.deleteTitle'),
        message: t('digitalFiles.deleteMessage', { name: f.display_name }),
        confirmLabel: tc('actions.delete'),
        variant: 'danger',
      }))
    )
      return
    const res = await fetch(join(`file_id=${encodeURIComponent(f.id)}`), { method: 'DELETE' })
    if (res.ok) {
      setFiles(prev => prev.filter(x => x.id !== f.id))
      showToast(t('digitalFiles.deleted'), 'success')
    } else {
      showToast(t('digitalFiles.couldNotDelete'), 'error')
    }
  }

  return (
    <div className="sm:col-span-2 pt-3 border-t border-border-default">
      <div className="flex items-center justify-between mb-2">
        <h4 className="text-sm font-medium text-foreground">{t('digitalFiles.title')}</h4>
        {canWrite && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={onPick}
              disabled={busy}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
              className="px-3 h-control-sm text-sm rounded-lg bg-accent-600 text-white disabled:opacity-50"
            >
              {busy ? t('digitalFiles.uploading') : t('digitalFiles.upload')}
            </button>
          </>
        )}
      </div>

      {loading ? (
        <p className="text-xs text-foreground-muted">{t('digitalFiles.loading')}</p>
      ) : files.length === 0 ? (
        <p className="text-xs text-foreground-muted">
          {draftId ? t('digitalFiles.emptyDraft') : t('digitalFiles.empty')}
        </p>
      ) : (
        <ul className="divide-y divide-border-default border border-border-default rounded">
          {files.map(f => (
            <li key={f.id} className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-3 py-2 text-sm">
              <span className={`shrink-0 uppercase ${badgeCls('muted')}`}>
                {/* i18n-keys: admin.commerce.digitalFiles.kinds.* */}
                {KINDS.includes(f.kind) ? t(`digitalFiles.kinds.${f.kind}`) : f.kind}
              </span>
              <span className="flex-1 min-w-0 truncate text-foreground" title={f.display_name}>
                {f.display_name}
              </span>
              {f.draft_id && (
                <span className={`shrink-0 ${badgeCls('amber')}`}>{t('digitalFiles.inDraft')}</span>
              )}
              <span className="shrink-0 text-xs text-foreground-muted">{fmtBytes(Number(f.size_bytes))}</span>
              <label className="shrink-0 flex items-center gap-1 text-xs text-foreground-muted">
                <input
                  type="checkbox"
                  checked={f.downloadable}
                  disabled={!canWrite}
                  onChange={() => toggleDownloadable(f)}
                />
                {t('digitalFiles.downloadable')}
              </label>
              {canWrite && (
                <IconButton icon={Trash2} label={tc('actions.delete')} variant="danger" size="sm" className="shrink-0" onClick={() => remove(f)} />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
