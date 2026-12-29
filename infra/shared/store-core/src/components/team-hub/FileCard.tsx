'use client'

import { FileSpreadsheet, FileText, Music, Presentation, File as FileIcon } from 'lucide-react'
import { fileSize } from '@/components/chat/format'

const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '')

/** Keeps the extension visible: a long name loses its middle, not its end. */
export function middleTruncate(name: string, max = 28): string {
  if (name.length <= max) return name
  const ext = extOf(name)
  const tail = ext ? `${name.slice(-(ext.length + 4))}` : name.slice(-6)
  const head = name.slice(0, Math.max(6, max - tail.length - 1))
  return `${head}…${tail}`
}

function look(ext: string, type: string) {
  if (ext === 'pdf') return { Icon: FileText, tint: 'bg-red-500/10 text-red-600 dark:text-red-400' }
  if (ext === 'doc' || ext === 'docx') return { Icon: FileText, tint: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' }
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return { Icon: FileSpreadsheet, tint: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' }
  if (ext === 'ppt' || ext === 'pptx') return { Icon: Presentation, tint: 'bg-orange-500/10 text-orange-600 dark:text-orange-400' }
  if (type.startsWith('audio/')) return { Icon: Music, tint: 'bg-violet-500/10 text-violet-600 dark:text-violet-400' }
  if (ext === 'txt') return { Icon: FileText, tint: 'bg-surface-secondary text-foreground-secondary' }
  return { Icon: FileIcon, tint: 'bg-surface-secondary text-foreground-secondary' }
}

/** A document: tinted type icon, name, size and extension; opens its signed link in a new tab. */
export default function FileCard({ name, size, type = '', url, className = '' }: { name: string; size: number; type?: string; url: string; className?: string }) {
  const ext = extOf(name)
  const { Icon, tint } = look(ext, type)
  const body = (
    <>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tint}`}>
        <Icon className="h-[18px] w-[18px]" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-foreground" title={name}>
          {middleTruncate(name)}
        </span>
        <span className="block text-[10px] uppercase text-foreground-muted">{[fileSize(size), ext].filter(Boolean).join(' · ')}</span>
      </span>
    </>
  )
  // phone-controls: keep (a file card, taller than 44)
  const cls = `flex w-64 max-w-full min-w-0 items-center gap-2 rounded-xl bg-surface-secondary/80 px-2 py-1.5 ${className}`
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${name}`} className={`${cls} hover:bg-surface-secondary`}>
      {body}
    </a>
  ) : (
    <div className={`${cls} opacity-70`}>{body}</div>
  )
}
