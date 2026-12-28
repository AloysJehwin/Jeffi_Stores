'use client'

import { FileText, Paperclip } from 'lucide-react'
import { fileSize } from '@/components/chat/format'
import { mediaKind } from '@controller/lib/owner-support/incidents/types'

/**
 * One file as it is best seen: a picture as a thumbnail, a video or a sound with its player, anything else (or a file
 * whose name alone was kept) as its name. The words come from the caller: the portal and the controller share it.
 */
export default function MediaPreview({
  url,
  name,
  mime,
  size,
  label,
  openLabel,
  missing,
}: {
  url: string | null
  name: string | null
  mime: string | null
  size?: number | null
  /** Its name when it has none: "Picture", "Voice note". */
  label: string
  /** The link's accessible name, "Open …". */
  openLabel: string
  /** Why it has no link: only its name was kept. */
  missing?: string
}) {
  const kind = mediaKind(mime) ?? 'document'
  const title = name ?? label
  const bytes = size ? fileSize(size) : null
  if (url && kind === 'image')
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={openLabel} className="inline-block max-w-full">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={title} loading="lazy" className="max-h-40 max-w-full rounded-lg border border-border-default object-contain" />
      </a>
    )
  if (url && (kind === 'video' || kind === 'audio'))
    return (
      <span className="flex w-full max-w-md flex-col gap-1">
        {kind === 'video' ? (
          <video src={url} controls preload="metadata" aria-label={title} className="max-h-64 w-full rounded-lg bg-black" />
        ) : (
          <audio src={url} controls preload="none" aria-label={title} className="h-10 w-full" />
        )}
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label={openLabel} className="truncate text-[11px] text-foreground-muted hover:underline">
          {title}
          {bytes && ` · ${bytes}`}
        </a>
      </span>
    )
  const inner = (
    <>
      {url ? <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden /> : <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden />}
      <span className="truncate">{title}</span>
      {bytes && <span className="shrink-0 font-normal text-foreground-muted">{bytes}</span>}
    </>
  )
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={openLabel} className="inline-flex max-w-full items-center gap-1.5 text-xs font-medium text-primary-600 hover:underline dark:text-primary-400">
      {inner}
    </a>
  ) : (
    <span title={missing} className="inline-flex max-w-full items-center gap-1.5 text-xs text-foreground-muted">
      {inner}
      {missing && <span className="sr-only">{missing}</span>}
    </span>
  )
}
