'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, ExternalLink, File as FileIcon, Link2, Play } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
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
// i18n-keys: admin.customers.waApp.media.tab.*
const TABS: Kind[] = ['media', 'docs', 'links']
const day = (iso: string, locale: string, timeZone?: string) => formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' }, timeZone)

/** Shared media, documents and links of the chat, newest first, a page at a time. Key it by chat. */
export default function WaMediaTab({ chatId }: { chatId: string }) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  const [kind, setKind] = useState<Kind>('media')
  const [pages, setPages] = useState<Record<Kind, Page>>({ media: EMPTY, docs: EMPTY, links: EMPTY })
  const [view, setView] = useState<MediaView | null>(null)

  const load = useCallback(
    async (k: Kind, before: string | null) => {
      setPages(p => ({ ...p, [k]: { ...p[k], busy: true, error: null } }))
      const r = await waApi<{ items?: WaMediaItem[]; nextBefore?: string | null }>(`chats/${chatId}/media?kind=${k}&limit=30${before ? `&before=${encodeURIComponent(before)}` : ''}`)
      setPages(p => ({
        ...p,
        [k]: r.ok ? { items: [...(before ? p[k].items : []), ...(r.data.items ?? [])], next: r.data.nextBefore ?? null, loaded: true, busy: false, error: null } : { ...p[k], loaded: true, busy: false, error: r.error ?? t('waApp.media.failed') },
      }))
    },
    [chatId, t]
  )

  useEffect(() => {
    if (!pages[kind].loaded && !pages[kind].busy) void load(kind, null)
  }, [kind, pages, load])

  const page = pages[kind]
  const images = page.items.map(i => i.attachment).filter((a): a is SupportAttachment => !!a && a.kind === 'image')
  const open = (a: SupportAttachment) => setView({ kind: 'images', items: images, index: Math.max(0, images.findIndex(x => x.id === a.id)) })

  return (
    <div>
      <div role="tablist" aria-label={t('waApp.media.shared')} className="mb-2 inline-flex rounded-lg bg-surface-secondary p-0.5 text-xs font-medium max-md:h-control max-md:p-1">
        {TABS.map(k => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`px-3 h-6 max-md:h-full rounded-md max-md:relative max-md:hit-44 ${kind === k ? 'bg-surface-elevated text-foreground shadow-sm' : 'text-foreground-muted hover:text-foreground'}`}>
            {t(`waApp.media.tab.${k}`)}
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
                  <a href={a.url} target="_blank" rel="noopener noreferrer" aria-label={t('waApp.media.openVideo', { name: a.name })} className="flex h-full w-full items-center justify-center">
                    {a.thumbUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.thumbUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                    )}
                    <Play className="relative h-6 w-6 text-white drop-shadow" />
                  </a>
                ) : (
                  <button type="button" onClick={() => open(a)} aria-label={t('waApp.media.view', { name: a.name })} className="h-full w-full">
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
                  <span className="block text-[10px] text-foreground-muted">{fileSize(a.size)} · {day(i.at, locale, timeZone)}</span>
                </span>
                <a href={downloadHref(a.url)} download aria-label={t('waApp.media.downloadName', { name: a.name })} title={t('waApp.media.download')} className="flex h-7 max-md:h-control w-7 max-md:w-control shrink-0 items-center justify-center rounded-md text-foreground-muted hover:bg-surface-secondary">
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
                  <span className="block text-[10px] text-foreground-muted">{day(i.at, locale, timeZone)}</span>
                </span>
                <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-foreground-muted" />
              </li>
            ) : null
          )}
        </ul>
      )}

      {page.loaded && !page.items.length && !page.error && <p className="text-xs text-foreground-muted">{kind === 'media' ? t('waApp.media.noMedia') : kind === 'docs' ? t('waApp.media.noDocs') : t('waApp.media.noLinks')}</p>}
      {page.error && <p role="alert" className="text-xs text-red-500 [overflow-wrap:anywhere]">{page.error}</p>}
      {page.busy && <p className="text-xs text-foreground-muted">{t('waApp.loading')}</p>}
      {page.next && !page.busy && (
        <button type="button" onClick={() => load(kind, page.next)} className="mt-2 h-control w-full rounded-lg border border-border-default text-xs font-medium text-foreground-secondary hover:bg-surface-secondary">
          {t('waApp.loadMore')}
        </button>
      )}
      {view && <MediaViewer view={view} onClose={() => setView(null)} onChange={setView} />}
    </div>
  )
}
