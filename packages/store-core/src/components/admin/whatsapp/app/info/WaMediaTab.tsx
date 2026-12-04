'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, ExternalLink, File as FileIcon, Link2, Play } from 'lucide-react'
import { fileSize } from '@/components/chat/format'
import type { SupportAttachment, WaMediaItem } from '@/lib/support/types'
import { waApi } from '../api'
import { downloadHref } from '../thread/api'
import { MediaViewer, type MediaView } from '../thread/MessageMedia'

type Kind = 'media' | 'docs' | 'links'
interface Page {
  items: WaMediaItem[]
  next: string | null
  loaded: boolean
  busy: boolean
  error: string | null
}
const EMPTY: Page = { items: [], next: null, loaded: false, busy: false, error: null }
const TABS: Array<[Kind, string]> = [['media', 'Media'], ['docs', 'Docs'], ['links', 'Links']]
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

/** Shared media, documents and links of the chat, newest first, a page at a time. Key it by chat. */
export default function WaMediaTab({ chatId }: { chatId: string }) {
  const [kind, setKind] = useState<Kind>('media')
  const [pages, setPages] = useState<Record<Kind, Page>>({ media: EMPTY, docs: EMPTY, links: EMPTY })
  const [view, setView] = useState<MediaView | null>(null)

  const load = useCallback(
    async (k: Kind, before: string | null) => {
      setPages(p => ({ ...p, [k]: { ...p[k], busy: true, error: null } }))
      const r = await waApi<{ items?: WaMediaItem[]; nextBefore?: string | null }>(`chats/${chatId}/media?kind=${k}&limit=30${before ? `&before=${encodeURIComponent(before)}` : ''}`)
      setPages(p => ({
        ...p,
        [k]: r.ok ? { items: [...(before ? p[k].items : []), ...(r.data.items ?? [])], next: r.data.nextBefore ?? null, loaded: true, busy: false, error: null } : { ...p[k], loaded: true, busy: false, error: r.error ?? 'Could not load' },
      }))
    },
    [chatId]
  )

  useEffect(() => {
    if (!pages[kind].loaded && !pages[kind].busy) void load(kind, null)
  }, [kind, pages, load])

  const page = pages[kind]
  const images = page.items.map(i => i.attachment).filter((a): a is SupportAttachment => !!a && a.kind === 'image')
  const open = (a: SupportAttachment) => setView({ kind: 'images', items: images, index: Math.max(0, images.findIndex(x => x.id === a.id)) })

  return (
    <div>
      <div role="tablist" aria-label="Shared items" className="mb-2 inline-flex rounded-lg bg-surface-secondary p-0.5 text-xs font-medium">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`px-3 h-6 rounded-md ${kind === k ? 'bg-surface-elevated text-foreground shadow-sm' : 'text-foreground-muted hover:text-foreground'}`}>
            {label}
          </button>
        ))}
      </div>

      {kind === 'media' && page.items.length > 0 && (
        <ul className="grid grid-cols-3 gap-1">
          {page.items.map(i => {
            const a = i.attachment
            if (!a) return null
            const video = a.kind === 'video'
            return (
              <li key={`${i.messageId}:${a.id}`} className="relative aspect-square overflow-hidden rounded-md bg-surface-secondary">
                {video ? (
                  <a href={a.url} target="_blank" rel="noopener noreferrer" aria-label={`Open video ${a.name}`} className="flex h-full w-full items-center justify-center">
                    {a.thumbUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.thumbUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                    )}
                    <Play className="relative h-6 w-6 text-white drop-shadow" />
                  </a>
                ) : (
                  <button type="button" onClick={() => open(a)} aria-label={`View ${a.name}`} className="h-full w-full">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={a.thumbUrl ?? a.url} alt={a.name} loading="lazy" className="h-full w-full object-cover" />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {kind === 'docs' && page.items.length > 0 && (
        <ul className="space-y-1">
          {page.items.map(i => {
            const a = i.attachment
            if (!a) return null
            return (
              <li key={`${i.messageId}:${a.id}`} className="flex items-center gap-2 rounded-lg border border-border-default bg-surface px-2.5 py-2">
                <FileIcon className="h-5 w-5 shrink-0 text-foreground-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-foreground" title={a.name}>{a.name}</span>
                  <span className="block text-[10px] text-foreground-muted">{fileSize(a.size)} · {day(i.at)}</span>
                </span>
                <a href={downloadHref(a.url)} download aria-label={`Download ${a.name}`} title="Download" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-foreground-muted hover:bg-surface-secondary">
                  <Download className="h-4 w-4" />
                </a>
              </li>
            )
          })}
        </ul>
      )}

      {kind === 'links' && page.items.length > 0 && (
        <ul className="space-y-1">
          {page.items.map(i =>
            i.link ? (
              <li key={`${i.messageId}:${i.link}`} className="flex items-start gap-2 rounded-lg border border-border-default bg-surface px-2.5 py-2">
                <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-foreground-muted" />
                <span className="min-w-0 flex-1">
                  <a href={i.link} target="_blank" rel="noopener noreferrer" className="block truncate text-xs font-medium text-primary-600 hover:underline dark:text-primary-400">{i.link}</a>
                  <span className="block text-[10px] text-foreground-muted">{day(i.at)}</span>
                </span>
                <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-foreground-muted" />
              </li>
            ) : null
          )}
        </ul>
      )}

      {page.loaded && !page.items.length && !page.error && <p className="text-xs text-foreground-muted">{kind === 'media' ? 'No photos or videos yet.' : kind === 'docs' ? 'No documents yet.' : 'No links yet.'}</p>}
      {page.error && <p role="alert" className="text-xs text-red-500">{page.error}</p>}
      {page.busy && <p className="text-xs text-foreground-muted">Loading…</p>}
      {page.next && !page.busy && (
        <button type="button" onClick={() => load(kind, page.next)} className="mt-2 h-8 w-full rounded-lg border border-border-default text-xs font-medium text-foreground-secondary hover:bg-surface-secondary">
          Load more
        </button>
      )}
      {view && <MediaViewer view={view} onClose={() => setView(null)} onChange={setView} />}
    </div>
  )
}
