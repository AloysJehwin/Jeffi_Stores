'use client'

import { useEffect, useState } from 'react'
import { Cloud, ExternalLink, Loader2, RefreshCw, Unlink } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit'
import { useConfirm } from '@/contexts/ConfirmContext'
import type { DriveFolder } from '@/lib/drive/types'
import type { SyncLink, TransferResult, WorkspaceFeature } from '@/lib/google-workspace/types'
import { googleApi, useWorkspaceStatus } from './api'
import { ConnectDialog, ReportDialog, type Report } from './dialogs'
import GoogleFolderPicker from './GoogleFolderPicker'
import { syncSummary, transferSummary } from './summary'

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const small = 'control-sm inline-flex items-center gap-1.5 border border-border-default bg-surface-elevated text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50'

/** The Google actions on our own folders and files: save a copy, link a folder, sync it. */
export function useDriveGoogle({ here, canWrite, onChanged }: { here: DriveFolder | null; canWrite: boolean; onChanged: () => void }) {
  const status = useWorkspaceStatus(canWrite)
  const toast = useActionToast()
  const confirm = useConfirm()
  const [gate, setGate] = useState<WorkspaceFeature | null>(null)
  const [save, setSave] = useState<{ files: string[]; folders: string[] } | null>(null)
  const [linking, setLinking] = useState<DriveFolder | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [link, setLink] = useState<SyncLink | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [version, setVersion] = useState(0)

  const enabled = canWrite && !!status?.configured
  const folderId = here?.id ?? null
  const connected = !!status?.connected

  useEffect(() => {
    setLink(null)
    if (!folderId || !connected) return
    let live = true
    googleApi.syncLink(folderId).then(
      d => live && setLink(d.link),
      () => {}
    )
    return () => {
      live = false
    }
  }, [folderId, connected, version])

  const need = (then: () => void) => (status?.features.drive ? then() : setGate('drive'))

  const showTransfer = (title: string, r: TransferResult, verb: 'Imported' | 'Saved') => {
    const summary = transferSummary(r, verb)
    if (r.skipped.length) setReport({ title, summary, skipped: r.skipped })
    else toast.success(summary)
  }

  const syncNow = async (id: string) => {
    setSyncing(true)
    try {
      const r = await googleApi.sync(id)
      if (r.skipped.length) setReport({ title: 'Sync finished', summary: syncSummary(r), skipped: r.skipped })
      else toast.success(syncSummary(r))
      onChanged()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSyncing(false)
      setVersion(v => v + 1)
    }
  }

  const unlink = async (l: SyncLink) => {
    const ok = await confirm({
      title: 'Unlink this folder?',
      message: `It stops syncing with “${l.googleFolderName}”. Files stay on both sides.`,
      confirmLabel: 'Unlink',
    })
    if (!ok) return
    try {
      await googleApi.unlink(l.folderId)
      toast.success('Unlinked')
    } catch (e: any) {
      toast.error(e.message)
    }
    setVersion(v => v + 1)
  }

  const banner = link ? (
    <div className="flex flex-wrap items-center gap-2 border-b border-border-default px-4 py-2 text-sm">
      <Cloud className="h-4 w-4 shrink-0 text-accent-500" />
      <span className="min-w-0 flex-1 text-foreground-secondary">
        Linked to Google Drive folder <strong className="break-all text-foreground">{link.googleFolderName}</strong>
        <span className="text-foreground-muted">{link.lastSyncedAt ? ` · synced ${when(link.lastSyncedAt)}` : ' · not synced yet'}</span>
      </span>
      {enabled && here && here.access !== 'view' && (
        <button type="button" disabled={syncing} onClick={() => need(() => syncNow(link.folderId))} className={small}>
          {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {syncing ? 'Syncing…' : 'Sync now'}
        </button>
      )}
      {link.webViewLink && (
        <a href={link.webViewLink} target="_blank" rel="noopener noreferrer" className={small}>
          <ExternalLink className="h-4 w-4" /> Open in Google
        </a>
      )}
      {enabled && here && here.access !== 'view' && !link.syncedUnder && (
        <button type="button" disabled={syncing} onClick={() => unlink(link)} className={small}>
          <Unlink className="h-4 w-4" /> Unlink
        </button>
      )}
    </div>
  ) : null

  const dialogs = (
    <>
      {gate && status && <ConnectDialog feature={gate} status={status} onClose={() => setGate(null)} />}
      {save && (
        <GoogleFolderPicker
          title="Save to Google Drive"
          verb="Save to"
          allowRoot
          note="A copy goes into the folder you choose. Saving again updates that copy, unless it was edited in Google."
          onClose={() => setSave(null)}
          onPick={async target => {
            try {
              const r = await googleApi.save(save.files, save.folders, target)
              setSave(null)
              showTransfer('Saved to Google Drive', r, 'Saved')
              onChanged()
            } catch (e: any) {
              toast.error(e.message)
            }
          }}
        />
      )}
      {linking && (
        <GoogleFolderPicker
          title={`Link “${linking.name}” to Google Drive`}
          verb="Link"
          note="Nothing moves until you press Sync now. Sync copies both ways, the newer file wins and nothing is deleted. Everyone who can open this folder will see what comes in."
          onClose={() => setLinking(null)}
          onPick={async target => {
            try {
              await googleApi.link(linking.id, target)
              setLinking(null)
              toast.success('Linked. Press Sync now to copy files.')
              setVersion(v => v + 1)
              onChanged()
            } catch (e: any) {
              toast.error(e.message)
            }
          }}
        />
      )}
      {report && <ReportDialog report={report} onClose={() => setReport(null)} />}
    </>
  )

  return {
    status,
    enabled,
    linked: !!link,
    banner,
    dialogs,
    showTransfer,
    save: (files: string[], folders: string[]) => need(() => setSave({ files, folders })),
    link: (folder: DriveFolder) => need(() => setLinking(folder)),
  }
}
