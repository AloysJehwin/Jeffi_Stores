'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronRight, CornerLeftUp, HardDrive } from 'lucide-react'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { Dialog } from '@/components/admin/kit'
import { GALLERY_FOLDER_ID, type DriveFolder } from '@/lib/drive/types'
import { driveApi, type DriveCrumb } from './api'
import { FolderGlyph } from './DriveItems'

/** Pick a destination folder. `exclude` hides the folders being moved (a folder can't go inside itself). */
export default function MoveDialog({
  title,
  exclude = [],
  allowRoot,
  onMove,
  onClose,
  moveLabel,
  rootLabel,
  extra,
}: {
  title: string
  exclude?: string[]
  allowRoot?: boolean
  onMove: (folderId: string | null) => Promise<void>
  onClose: () => void
  /** The button once a destination is open; "Move to …" by default. */
  moveLabel?: (place: string) => string
  rootLabel?: string
  /** Choices shown above the folder list (import format). */
  extra?: ReactNode
}) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const [at, setAt] = useState<string>('root')
  const [folders, setFolders] = useState<DriveFolder[] | null>(null)
  const [path, setPath] = useState<DriveCrumb[]>([])
  const [here, setHere] = useState<DriveFolder | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setFolders(null)
    driveApi.list({ folder: at }).then(
      d => {
        setFolders(d.folders.filter(f => f.id !== GALLERY_FOLDER_ID && !exclude.includes(f.id)))
        setPath(d.path)
        setHere(d.folder)
      },
      () => setFolders([])
    )
  }, [at]) // eslint-disable-line react-hooks/exhaustive-deps

  const canDrop = at === 'root' ? !!allowRoot : !!here && here.access !== 'view'
  const up = path.length > 1 ? path[path.length - 2].id : 'root'
  const place = at === 'root' ? (rootLabel ?? t('drive.move.topLevel')) : (here?.name ?? '')

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      zIndex="z-[1100]"
      title={title}
      footer={
        <>
          <button type="button" onClick={onClose} className="control-md border border-border-default text-foreground-secondary hover:bg-surface-secondary">
            {tc('actions.cancel')}
          </button>
          <button
            type="button"
            disabled={!canDrop || busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onMove(at === 'root' ? null : at)
              } finally {
                setBusy(false)
              }
            }}
            className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
          >
            {!canDrop ? t('drive.openFolder') : moveLabel ? moveLabel(place) : t('drive.move.moveTo', { place })}
          </button>
        </>
      }
    >
      {extra}
      <div className="mb-2 flex items-center gap-1 text-sm text-foreground-secondary">
        <HardDrive className="h-4 w-4" />
        <button type="button" onClick={() => setAt('root')} className="hover:underline">
          {t('drive.drive')}
        </button>
        {path.map(c => (
          <span key={c.id} className="flex min-w-0 items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5" />
            <button type="button" onClick={() => setAt(c.id)} className="truncate hover:underline">
              {c.name}
            </button>
          </span>
        ))}
      </div>
      <div className="max-h-72 min-h-[10rem] overflow-y-auto rounded-lg border border-border-default">
        {at !== 'root' && (
          <button type="button" onClick={() => setAt(up)} className="flex w-full items-center gap-2 border-b border-border-default px-3 py-2 max-md:min-h-control text-sm text-foreground-secondary hover:bg-surface-secondary">
            <CornerLeftUp className="h-4 w-4" /> {t('drive.move.up')}
          </button>
        )}
        {!folders ? (
          <div className="px-3 py-3">
            <LoadingLines lines={4} />
          </div>
        ) : !folders.length ? (
          <p className="px-3 py-6 text-center text-sm text-foreground-muted">{t('drive.noFolders')}</p>
        ) : (
          folders.map(f => (
            <button key={f.id} type="button" onClick={() => setAt(f.id)} className="flex w-full items-center gap-2.5 px-3 py-2 max-md:min-h-control text-start text-sm text-foreground hover:bg-surface-secondary">
              <FolderGlyph f={f} className="h-4 w-4" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <ChevronRight className="h-4 w-4 text-foreground-muted" />
            </button>
          ))
        )}
      </div>
    </Dialog>
  )
}
