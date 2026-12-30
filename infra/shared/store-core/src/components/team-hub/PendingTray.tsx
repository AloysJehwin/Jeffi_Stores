'use client'

import { Film, FileText, Image as ImageIcon, Music, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { fileSize } from '@/components/chat/format'
import type { AttachmentKind, RecordRef, TeamAttachment } from '@/lib/team-hub/types'
import { RecordChip } from './RecordCards'
import type { MediaMeta } from './upload'

export interface Pending {
  id: string
  file: File
  kind: AttachmentKind | null
  status: 'uploading' | 'done' | 'error'
  /** 0..1 */
  progress: number
  attachment?: TeamAttachment
  meta: MediaMeta
  error?: string
  preview?: string
}

export interface PendingRecord {
  ref: RecordRef
  title?: string
}

const KIND_ICON = { image: ImageIcon, video: Film, audio: Music, voice: Music, file: FileText }

/** What is about to be sent: files with live upload progress, and shared-record chips. */
export default function PendingTray({ items, records, onCancel, onRemoveRecord }: { items: Pending[]; records: PendingRecord[]; onCancel: (id: string) => void; onRemoveRecord: (ref: RecordRef) => void }) {
  const t = useTranslations('ui.chat')
  if (!items.length && !records.length) return null
  return (
    <div className="mb-2 space-y-1.5">
      {items.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label={t('composer.attachments')}>
          {items.map(p => {
            const Icon = KIND_ICON[p.kind ?? 'file']
            const uploading = p.status === 'uploading'
            return (
              <li key={p.id} className={`flex w-52 shrink-0 items-center gap-2 rounded-lg border bg-surface-secondary p-1.5 text-xs ${p.status === 'error' ? 'border-red-400' : 'border-border-default'}`}>
                {p.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.preview} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" />
                ) : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-violet-500/10 text-violet-600 dark:text-violet-300">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground" title={p.file.name}>{p.file.name}</span>
                  <span className={`block truncate text-[10px] ${p.status === 'error' ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>{p.status === 'error' ? p.error ?? t('errors.uploadFailed') : fileSize(p.file.size)}</span>
                  {uploading && (
                    <span role="progressbar" aria-label={t('composer.uploadingFile', { name: p.file.name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.progress * 100)} className="mt-1 block h-1 overflow-hidden rounded-full bg-border-default">
                      <span className="block h-full rounded-full bg-primary-500 transition-[width]" style={{ width: `${Math.round(p.progress * 100)}%` }} />
                    </span>
                  )}
                </span>
                <button type="button" aria-label={uploading ? t('composer.cancelUpload', { name: p.file.name }) : t('composer.removeFile', { name: p.file.name })} onClick={() => onCancel(p.id)} className="flex h-6 w-6 max-md:size-control shrink-0 items-center justify-center rounded-full text-foreground-muted hover:bg-surface">
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {records.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t('composer.sharedRecords')}>
          {records.map(r => (
            <li key={`${r.ref.kind}:${r.ref.id}`}>
              <RecordChip record={r.ref} label={r.title} onRemove={() => onRemoveRecord(r.ref)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
