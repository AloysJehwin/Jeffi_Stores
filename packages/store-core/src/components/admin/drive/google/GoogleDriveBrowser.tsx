'use client'

import { useEffect, useState } from 'react'
import { ChevronRight, Cloud, Download, ExternalLink, File, FileSpreadsheet, FileText, Folder, Image as ImageIcon, Presentation, Search, Users, Video, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { EmptyState, ErrorState, fieldInputCls, useActionToast } from '@/components/admin/kit'
import { formatBytes, type DriveFile, type DriveKind } from '@/lib/drive/types'
import { GOOGLE_SHEET_MIME, GOOGLE_SLIDES_MIME, type GoogleItem, type TransferResult, type WorkspaceStatus } from '@/lib/google-workspace/types'
import FilePreview from '../FilePreview'
import MoveDialog from '../MoveDialog'
import { DriveItemsLoading } from '../DriveLoading'
import { connectGoogle, GoogleCallError, googleApi } from './api'
import type { GoogleCrumb } from './GoogleFolderPicker'
import Ltr from '@/components/ui/Ltr'

const PREVIEW_MAX = 25 * 1024 * 1024
const PREVIEWABLE = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp4|ogg|wav|x-wav|aac)|application\/pdf)$/
const EXPORTABLE = /^application\/vnd\.google-apps\.(document|spreadsheet|presentation)$/

/** What our preview dialog needs, or null when only Google can show it. */
export function previewFileFor(i: GoogleItem): DriveFile | null {
  const mime = EXPORTABLE.test(i.mimeType) ? 'application/pdf' : i.mimeType
  if (!PREVIEWABLE.test(mime) || (i.size ?? 0) > PREVIEW_MAX) return null
  const kind: DriveKind = mime === 'application/pdf' ? 'pdf' : (mime.split('/')[0] as 'image' | 'video' | 'audio')
  const url = googleApi.previewUrl(i.id)
  return {
    id: i.id,
    folderId: null,
    name: i.name,
    mime,
    kind,
    size: i.size ?? 0,
    width: null,
    height: null,
    duration: null,
    blurhash: null,
    source: 'google',
    createdAt: i.modifiedAt ?? new Date().toISOString(),
    uploadedBy: null,
    url,
    thumbUrl: null,
    downloadUrl: `${url}?download=1`,
    ...(i.webViewLink ? { google: { url: i.webViewLink } } : {}),
  }
}

function icon(i: GoogleItem) {
  if (i.isFolder) return Folder
  if (i.mimeType === GOOGLE_SHEET_MIME || /spreadsheet|csv/.test(i.mimeType)) return FileSpreadsheet
  if (i.mimeType === GOOGLE_SLIDES_MIME || /presentation/.test(i.mimeType)) return Presentation
  if (i.mimeType.startsWith('image/')) return ImageIcon
  if (i.mimeType.startsWith('video/')) return Video
  if (/document|pdf|text/.test(i.mimeType)) return FileText
  return File
}

const day = (iso: string | null, locale: string) => (iso ? new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric' }) : '')

/** The linked Google Drive as a source: browse, search, preview, and import what is ticked. */
export default function GoogleDriveBrowser({ status, onImported }: { status: WorkspaceStatus; onImported: (r: TransferResult & { folderId: string }) => void }) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const locale = useLocale()
  const toast = useActionToast()
  const [path, setPath] = useState<GoogleCrumb[]>([])
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  const [items, setItems] = useState<GoogleItem[] | null>(null)
  const [drives, setDrives] = useState<{ id: string; name: string }[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [error, setError] = useState<{ message: string; code?: string } | null>(null)
  const [reload, setReload] = useState(0)
  const [selected, setSelected] = useState<Map<string, GoogleItem>>(new Map())
  const [preview, setPreview] = useState<DriveFile | null>(null)
  const [importing, setImporting] = useState(false)
  const [format, setFormat] = useState<'office' | 'pdf'>('office')
  const at = path[path.length - 1]
  const ready = status.features.drive

  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 350)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (!ready) return
    const ac = new AbortController()
    setItems(null)
    setError(null)
    googleApi.files({ folder: at?.id ?? 'root', drive: at?.driveId, q }, ac.signal).then(
      d => {
        setItems(d.items)
        setDrives(d.sharedDrives)
        setNext(d.nextPageToken)
      },
      (e: GoogleCallError) => !ac.signal.aborted && setError({ message: e.message, code: e.code })
    )
    return () => ac.abort()
  }, [at?.id, at?.driveId, q, ready, reload])

  if (!ready) {
    return (
      <div className="p-6">
        <EmptyState
          bare
          icon={<Cloud className="h-5 w-5" />}
          title={status.connected ? t('drive.google.allowTitle') : t('drive.google.connectWorkspace')}
          body={t('drive.google.browseBody')}
          actionNode={
            status.canManage ? (
              <button type="button" onClick={() => connectGoogle('drive')} className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600">
                {status.connected ? t('drive.google.allowDrive') : t('drive.google.connectDrive')}
              </button>
            ) : undefined
          }
        />
      </div>
    )
  }

  const open = (path_: GoogleCrumb[]) => {
    setSearch('')
    setQ('')
    setPath(path_)
  }
  const toggle = (i: GoogleItem) =>
    setSelected(s => {
      const n = new Map(s)
      if (n.has(i.id)) n.delete(i.id)
      else n.set(i.id, i)
      return n
    })
  const view = (i: GoogleItem) => {
    if (i.isFolder) return open([...(q ? [] : path), { id: i.id, name: i.name, driveId: i.driveId ?? undefined }])
    const f = previewFileFor(i)
    if (f) setPreview(f)
    else if (i.webViewLink) window.open(i.webViewLink, '_blank', 'noopener')
    else toast.info(t('drive.google.noPreview'))
  }
  const more = async () => {
    try {
      const d = await googleApi.files({ folder: at?.id ?? 'root', drive: at?.driveId, q, pageToken: next! })
      setItems(list => [...(list ?? []), ...d.items])
      setNext(d.nextPageToken)
    } catch (e: any) {
      toast.error(e.message)
    }
  }

  const picked = [...selected.values()]
  const converts = picked.some(i => i.isNative || i.isFolder)
  const row = 'flex items-center gap-3 border-b border-border-default px-4 py-2.5'

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-border-default px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-sm">
          <button type="button" onClick={() => open([])} className="rounded px-1.5 py-0.5 font-semibold text-foreground hover:bg-surface-secondary">
            Google Drive
          </button>
          {q ? (
            <span className="text-foreground-muted">{t('drive.google.searchResults')}</span>
          ) : (
            path.map((c, i) => (
              <span key={c.id} className="flex min-w-0 items-center gap-1">
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-foreground-muted" />
                <button type="button" onClick={() => open(path.slice(0, i + 1))} className="min-w-0 truncate rounded px-1.5 py-0.5 text-foreground-secondary hover:bg-surface-secondary">
                  {c.name}
                </button>
              </span>
            ))
          )}
        </div>
        {status.email && <span className="hidden truncate text-xs text-foreground-muted md:inline"><Ltr>{status.email}</Ltr></span>}
      </div>

      <div className="border-b border-border-default px-4 py-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('drive.google.searchPlaceholder')} className={`${fieldInputCls} w-full ps-8`} />
        </div>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border-default bg-surface-secondary px-4 py-2 text-sm">
          <button type="button" onClick={() => setSelected(new Map())} aria-label={t('drive.clearSelection')} className="flex h-7 max-md:h-control w-7 max-md:w-control items-center justify-center rounded-md hover:bg-surface-elevated">
            <X className="h-4 w-4" />
          </button>
          <span className="font-medium text-foreground">{t('drive.selected', { count: selected.size })}</span>
          <button type="button" onClick={() => setImporting(true)} className="control-sm ms-auto inline-flex items-center gap-1.5 bg-accent-500 font-semibold text-white hover:bg-accent-600">
            <Download className="h-4 w-4" /> {t('drive.google.import')}
          </button>
        </div>
      )}

      <div className="admin-pane min-h-[50vh] lg:flex-1">
        {error ? (
          <ErrorState
            bare
            body={error.message}
            actionNode={
              error.code === 'reconnect' || error.code === 'scope_missing' ? (
                <button type="button" onClick={() => connectGoogle('drive')} className="control-md border border-border-default">
                  {t('drive.google.connectAgain')}
                </button>
              ) : (
                <button type="button" onClick={() => setReload(n => n + 1)} className="control-md border border-border-default">
                  {tc('actions.retry')}
                </button>
              )
            }
          />
        ) : !items ? (
          <div className="p-4">
            <DriveItemsLoading view="list" />
          </div>
        ) : !items.length && !drives.length ? (
          <EmptyState bare icon={<Cloud className="h-5 w-5" />} title={q ? t('drive.empty.noMatch') : t('drive.empty.folder')} />
        ) : (
          <>
            <ul>
              {items.map(i => {
                const Icon = icon(i)
                return (
                  <li key={i.id} className={row}>
                    <input type="checkbox" checked={selected.has(i.id)} onChange={() => toggle(i)} aria-label={t('drive.select', { name: i.name })} className="h-4 w-4 shrink-0" />
                    <button type="button" onClick={() => view(i)} className="flex min-w-0 flex-1 items-center gap-2.5 text-start">
                      <Icon className="h-5 w-5 shrink-0 text-foreground-muted" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-foreground">{i.name}</span>
                        <span className="block text-xs text-foreground-muted">{[day(i.modifiedAt, locale), i.size != null ? formatBytes(i.size) : ''].filter(Boolean).join(' · ')}</span>
                      </span>
                    </button>
                    {i.webViewLink && (
                      <a href={i.webViewLink} target="_blank" rel="noopener noreferrer" aria-label={t('drive.google.openNamed', { name: i.name })} className="flex h-control w-control shrink-0 items-center justify-center rounded-md text-foreground-muted hover:bg-surface-secondary hover:text-foreground">
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                  </li>
                )
              })}
            </ul>
            {next && (
              <div className="flex justify-center p-4">
                <button type="button" onClick={more} className="control-sm border border-border-default text-foreground-secondary hover:bg-surface-secondary">
                  {t('drive.showMore')}
                </button>
              </div>
            )}
            {drives.length > 0 && (
              <>
                <p className="px-4 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{t('drive.google.sharedDrives')}</p>
                <ul>
                  {drives.map(s => (
                    <li key={s.id} className={row}>
                      <button type="button" onClick={() => open([{ id: s.id, name: s.name, driveId: s.id }])} className="flex min-w-0 flex-1 items-center gap-2.5 text-start text-sm text-foreground">
                        <Users className="h-5 w-5 shrink-0 text-foreground-muted" />
                        <span className="truncate">{s.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>

      {preview && <FilePreview f={preview} onClose={() => setPreview(null)} />}
      {importing && (
        <MoveDialog
          title={picked.length === 1 ? t('drive.google.importOne', { name: picked[0].name }) : t('drive.google.importMany', { count: picked.length })}
          moveLabel={place => t('drive.google.importTo', { place })}
          allowRoot
          rootLabel={t('drive.google.myFiles')}
          extra={
            converts ? (
              <fieldset className="mb-3 space-y-1 text-sm text-foreground">
                <legend className="mb-1 text-xs font-semibold text-foreground-secondary">{t('drive.google.arriveAs')}</legend>
                {(['office', 'pdf'] as const).map(v => (
                  <label key={v} className="flex items-center gap-2">
                    <input type="radio" name="google-format" checked={format === v} onChange={() => setFormat(v)} />
                    {v === 'office' ? t('drive.google.office') : t('drive.google.pdf')}
                  </label>
                ))}
              </fieldset>
            ) : undefined
          }
          onClose={() => setImporting(false)}
          onMove={async to => {
            try {
              const r = await googleApi.import([...selected.keys()], to, format)
              setImporting(false)
              setSelected(new Map())
              onImported(r)
            } catch (e: any) {
              toast.error(e.message)
            }
          }}
        />
      )}
    </>
  )
}
