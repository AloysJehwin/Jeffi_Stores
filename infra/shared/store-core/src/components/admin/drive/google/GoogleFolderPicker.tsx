'use client'

import { useEffect, useState } from 'react'
import { ChevronRight, Folder, HardDrive, Users } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Dialog } from '@/components/admin/kit'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import type { GoogleItem } from '@/lib/google-workspace/types'
import { googleApi } from './api'

export interface GoogleCrumb {
  id: string
  name: string
  driveId?: string
}

/** Pick a folder in the linked Google Drive. `allowRoot` offers My Drive itself as the target. */
export default function GoogleFolderPicker({
  title,
  verb,
  pickLabel,
  note,
  allowRoot,
  onPick,
  onClose,
}: {
  title: string
  verb?: string
  /** The whole button label for a folder name; wins over `verb`. */
  pickLabel?: (name: string) => string
  note?: string
  allowRoot?: boolean
  onPick: (id: string, name: string) => Promise<void>
  onClose: () => void
}) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const [path, setPath] = useState<GoogleCrumb[]>([])
  const [items, setItems] = useState<GoogleItem[] | null>(null)
  const [drives, setDrives] = useState<{ id: string; name: string }[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const at = path[path.length - 1]
  const folder = at?.id ?? 'root'

  useEffect(() => {
    const ac = new AbortController()
    setItems(null)
    setError(null)
    googleApi.files({ folder, drive: at?.driveId }, ac.signal).then(
      d => {
        setItems(d.items.filter(i => i.isFolder))
        setDrives(d.sharedDrives)
        // Folders sort first, so more pages only matter while the last row is still a folder.
        setNext(d.items.length && d.items[d.items.length - 1].isFolder ? d.nextPageToken : null)
      },
      e => !ac.signal.aborted && setError(e.message)
    )
    return () => ac.abort()
  }, [folder, at?.driveId])

  const more = async () => {
    const d = await googleApi.files({ folder, drive: at?.driveId, pageToken: next! }).catch(() => null)
    if (!d) return
    setItems(list => [...(list ?? []), ...d.items.filter(i => i.isFolder)])
    setNext(d.items.length && d.items[d.items.length - 1].isFolder ? d.nextPageToken : null)
  }

  const canPick = at ? at.id !== at.driveId || !!allowRoot : !!allowRoot
  const name = at?.name ?? t('drive.myDrive')
  const pickText = () => (pickLabel ? pickLabel(name) : `${verb} “${name}”`)
  const row = 'flex w-full items-center gap-2.5 px-3 py-2 max-md:min-h-control text-start text-sm text-foreground hover:bg-surface-secondary'

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      zIndex="z-[1100]"
      title={title}
      description={note}
      footer={
        <>
          <button type="button" onClick={onClose} className="control-md border border-border-default text-foreground-secondary hover:bg-surface-secondary">
            {tc('actions.cancel')}
          </button>
          <button
            type="button"
            disabled={!canPick || busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onPick(folder, name)
              } finally {
                setBusy(false)
              }
            }}
            className="control-md max-w-full truncate bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
          >
            {busy ? t('drive.google.working') : canPick ? pickText() : t('drive.openFolder')}
          </button>
        </>
      }
    >
      <div className="mb-2 flex flex-wrap items-center gap-1 text-sm text-foreground-secondary">
        <HardDrive className="h-4 w-4" />
        <button type="button" onClick={() => setPath([])} className="hover:underline">
          {t('drive.myDrive')}
        </button>
        {path.map((c, i) => (
          <span key={c.id} className="flex min-w-0 items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5" />
            <button type="button" onClick={() => setPath(path.slice(0, i + 1))} className="truncate hover:underline">
              {c.name}
            </button>
          </span>
        ))}
      </div>
      <div className="max-h-72 min-h-[10rem] overflow-y-auto rounded-lg border border-border-default">
        {error ? (
          <p className="px-3 py-6 text-center text-sm text-red-600 [overflow-wrap:anywhere]">{error}</p>
        ) : !items ? (
          <div className="px-3 py-3">
            <LoadingLines lines={4} />
          </div>
        ) : (
          <>
            {!items.length && !drives.length && <p className="px-3 py-6 text-center text-sm text-foreground-muted">{t('drive.noFolders')}</p>}
            {items.map(f => (
              <button key={f.id} type="button" onClick={() => setPath([...path, { id: f.id, name: f.name, driveId: at?.driveId }])} className={row}>
                <Folder className="h-4 w-4 text-foreground-muted" />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <ChevronRight className="h-4 w-4 text-foreground-muted" />
              </button>
            ))}
            {next && (
              <button type="button" onClick={more} className={`${row} justify-center text-foreground-secondary`}>
                {t('drive.showMore')}
              </button>
            )}
            {!at &&
              drives.map(s => (
                <button key={s.id} type="button" onClick={() => setPath([{ id: s.id, name: s.name, driveId: s.id }])} className={row}>
                  <Users className="h-4 w-4 text-foreground-muted" />
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  <span className="text-xs text-foreground-muted">{t('drive.google.sharedDrive')}</span>
                </button>
              ))}
          </>
        )}
      </div>
    </Dialog>
  )
}
