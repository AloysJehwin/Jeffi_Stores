'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { NoteAttachment } from '@/lib/shared/customer-notes-shared'

export default function NoteAttachments({
  attachments,
  size = 'md',
}: {
  attachments: NoteAttachment[]
  size?: 'sm' | 'md'
}) {
  const t = useTranslations('admin.customers')
  const [open, setOpen] = useState<NoteAttachment | null>(null)
  if (!attachments || attachments.length === 0) return null
  const images = attachments.filter(a => a.kind === 'image')
  const audio = attachments.filter(a => a.kind === 'audio')
  const dim = size === 'sm' ? 'w-16 h-16' : 'w-24 h-24'

  return (
    <div className="mt-3 space-y-2">
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map(a => (
            <button
              key={a.id}
              type="button"
              onClick={() => setOpen(a)}
              className={`${dim} rounded-lg overflow-hidden border border-border-default hover:ring-2 hover:ring-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500`}
              title={a.originalName || t('notes.attachments.photo')}
            >
              <img
                src={a.thumbnailUrl || a.url}
                alt={a.originalName || t('notes.attachments.notePhoto')}
                className="w-full h-full object-cover"
                loading="lazy"
              />
            </button>
          ))}
        </div>
      )}
      {audio.map(a => (
        <div key={a.id} className="flex items-center gap-2">
          <audio controls preload="none" src={a.url} className="h-9 max-w-full" />
          {a.durationSeconds ? <span className="text-[11px] text-foreground-muted">{t('notes.attachments.seconds', { n: a.durationSeconds })}</span> : null}
        </div>
      ))}
      {open && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
          onClick={() => setOpen(null)}
          role="dialog"
          aria-modal="true"
        >
          <img
            src={open.url}
            alt={open.originalName || t('notes.attachments.notePhoto')}
            className="max-w-full max-h-full rounded-lg shadow-2xl"
            onClick={e => e.stopPropagation()}
          />
          <div className="absolute top-4 end-4 flex gap-2">
            <a
              href={open.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={e => e.stopPropagation()}
              className="text-xs px-3 py-1.5 rounded-lg bg-white/90 text-gray-900 font-medium max-md:inline-flex max-md:items-center max-md:min-h-control"
            >
              {t('notes.attachments.openOriginal')}
            </a>
            <button
              type="button"
              onClick={() => setOpen(null)}
              className="text-xs px-3 py-1.5 max-md:min-h-control rounded-lg bg-white/90 text-gray-900 font-medium"
            >
              {t('notes.attachments.close')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
