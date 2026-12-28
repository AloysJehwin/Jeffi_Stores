'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { Images, ImageUp, Loader2, Search, Sparkles } from 'lucide-react'
import { intoView } from '@/components/admin/ai/useMade'
import { Dialog } from '@/components/admin/kit/dialog'
import { STOCK_SOURCES } from '@/lib/ai/stock-credits'
import type { PictureShape, SpotPicture } from '@/lib/showcase/spots'
import type { PhotoHit } from '@controller/lib/showcase-builder/pictures'
import { Segmented } from '../../../_ui'
import { errorCls, fieldInput, fieldLabel, fieldRow, noteCls, primaryBtn } from '../../ui'
import { BASE, MakeFooter, MakePane, send, useMakePicture } from './MakePicture'
import { uploadShowcaseImage } from './useShowcaseDetails'

// Choosing one picture for a Showcase: a free photo (Pexels and Pixabay), one made by AI for a flat price from the
// wallet, or the owner's own file. `own` places (their work) take only their own file.

type Tab = 'photos' | 'ai' | 'upload'
const ACCEPT = 'image/png,image/jpeg,image/webp'

interface Props {
  onClose: () => void
  /** Puts the picture in place; false (or a throw) keeps the dialog open with an error. */
  onPick: (p: SpotPicture) => void | boolean | Promise<void | boolean>
  /** What the picture should show: the first search. */
  subject: string
  shape?: PictureShape
  own?: boolean
  uploadKind: 'service' | 'work'
  /** The site it is for; null until a new site's draft is saved. */
  siteId: string | null
}

export default function PictureDialog({ onClose, onPick, subject, shape = 'landscape', own = false, uploadKind, siteId }: Props) {
  const t = useTranslations('controller.ecom')
  const [tab, setTab] = useState<Tab>(own ? 'upload' : 'photos')
  // What is being fetched or saved: a photo's id, 'upload' or 'use'.
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])

  const place = async (pic: SpotPicture) => {
    const ok = await Promise.resolve(onPick(pic)).catch(() => false)
    if (!open.current) return
    if (ok === false) setError(t('showcase.picture.saveFailed'))
    else onClose()
  }
  const run = async (what: string, fn: () => Promise<void>) => {
    if (busy) return
    setBusy(what)
    setError(null)
    try {
      await fn()
    } finally {
      if (open.current) setBusy(null)
    }
  }
  const maker = useMakePicture({ shown: tab === 'ai', subject, shape, siteId, fail: setError })
  const use = (pic: SpotPicture) => void run('use', () => place(pic))

  return (
    <Dialog
      open
      onClose={onClose}
      size={own ? 'md' : 'xl'}
      dismissible={!busy}
      title={t('showcase.picture.title')}
      description={subject ? t('showcase.picture.forWhat', { subject }) : undefined}
      footer={tab === 'ai' && siteId ? <MakeFooter maker={maker} busy={busy} onUse={use} /> : undefined}
    >
      <div className="space-y-4">
        {!own && (
          <Segmented<Tab>
            ariaLabel={t('showcase.picture.tabsAria')}
            value={tab}
            onChange={v => {
              setTab(v)
              setError(null)
            }}
            wrap="fill"
            options={[
              { value: 'photos', label: t('showcase.picture.photos'), icon: Images },
              { value: 'ai', label: t('showcase.picture.ai'), icon: Sparkles },
              { value: 'upload', label: t('showcase.picture.upload'), icon: ImageUp },
            ]}
          />
        )}
        {error && (
          <p role="alert" ref={intoView} className={`break-words text-sm ${errorCls}`}>
            {error}
          </p>
        )}
        {/* Both searching tabs stay mounted, so a look at another one loses nothing. */}
        {!own && (
          <>
            <div hidden={tab !== 'photos'}>
              <Photos subject={subject} shape={shape} busy={busy} run={run} place={place} fail={setError} />
            </div>
            <div hidden={tab !== 'ai'}>
              {siteId ? <MakePane maker={maker} onUse={use} /> : <p className={`${noteCls} org-sand text-foreground-secondary`}>{t('showcase.picture.needDraft')}</p>}
            </div>
          </>
        )}
        {tab === 'upload' && <Upload own={own} kind={uploadKind} siteId={siteId} busy={busy} run={run} place={place} fail={setError} />}
      </div>
    </Dialog>
  )
}

interface PaneProps {
  busy: string | null
  run: (what: string, fn: () => Promise<void>) => Promise<void>
  place: (p: SpotPicture) => Promise<void>
  fail: (message: string) => void
}

function Photos({ subject, shape, busy, run, place, fail }: PaneProps & { subject: string; shape: PictureShape }) {
  const t = useTranslations('controller.ecom')
  const [words, setWords] = useState(subject)
  // The search the photos on screen came from: picking one names it.
  const [found, setFound] = useState<{ q: string; photos: PhotoHit[] } | null>(null)
  const [searching, setSearching] = useState(false)
  const [down, setDown] = useState(false)
  const turn = useRef(0)

  const search = useCallback(
    async (q: string) => {
      const mine = ++turn.current
      setSearching(true)
      setDown(false)
      const data = await fetch(`${BASE}?${new URLSearchParams({ q, shape })}`)
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
      if (mine !== turn.current) return
      setSearching(false)
      if (Array.isArray(data?.photos)) setFound({ q, photos: data.photos })
      else setDown(true)
    },
    [shape]
  )
  useEffect(() => {
    if (subject.trim()) void search(subject.trim())
    const turns = turn
    return () => {
      turns.current++
    }
  }, [subject, search])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (words.trim()) void search(words.trim())
  }
  const pick = (h: PhotoHit) =>
    run(h.id, async () => {
      const { ok, data } = await send(BASE, { q: found!.q, shape, id: h.id }).catch(() => ({ ok: false, data: {} as Record<string, any> }))
      if (!ok || typeof data.url !== 'string') return fail(t('showcase.picture.photoFailed'))
      await place({ image: data.url, alt: typeof data.alt === 'string' ? data.alt : '', credit: data.credit ?? null })
    })
  const library = (source: PhotoHit['source']) =>
    function LibraryLink(chunks: React.ReactNode) {
      return (
        <a href={STOCK_SOURCES[source].url} target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">
          {chunks}
        </a>
      )
    }

  return (
    <div className="space-y-4">
      <form onSubmit={submit} role="search">
        <label htmlFor="picture-search" className={fieldLabel}>
          {t('showcase.picture.searchLabel')}
        </label>
        <div className="flex items-center gap-2">
          <input id="picture-search" type="search" enterKeyHint="search" className={`${fieldInput} min-w-0 flex-1`} maxLength={100} placeholder={t('showcase.picture.searchPlaceholder')} value={words} onChange={e => setWords(e.target.value)} />
          <button type="submit" disabled={!words.trim() || searching} className={`${primaryBtn} ${fieldRow} shrink-0`}>
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            <span className="max-sm:sr-only">{t('showcase.picture.search')}</span>
          </button>
        </div>
      </form>
      <div aria-live="polite" className="sr-only">
        {searching ? t('showcase.picture.searching') : found ? t('showcase.picture.count', { count: found.photos.length }) : ''}
      </div>
      {down ? (
        <p role="alert" className={`${noteCls} org-peach text-foreground`}>
          {t('showcase.picture.searchDown')}
        </p>
      ) : searching && !found ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-hidden>
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="relative block aspect-[4/3] overflow-hidden rounded-xl bg-surface-secondary">
              <span className="ecom-shimmer absolute inset-0" />
            </span>
          ))}
        </div>
      ) : found && !found.photos.length ? (
        <p className={`${noteCls} org-sand text-foreground-secondary`}>{t('showcase.picture.none')}</p>
      ) : (
        found && (
          <ul className={`grid grid-cols-2 gap-x-3 gap-y-4 transition-opacity sm:grid-cols-3 lg:grid-cols-4 ${searching ? 'opacity-50' : ''}`}>
            {found.photos.map(h => (
              <li key={h.id} className="min-w-0">
                <button
                  type="button"
                  disabled={!!busy || searching}
                  onClick={() => void pick(h)}
                  aria-label={t('showcase.picture.usePhoto', { what: h.alt || found.q })}
                  className="ecom-focus group relative block aspect-[4/3] w-full overflow-hidden rounded-xl bg-surface-secondary disabled:cursor-default"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={h.thumb} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-105" />
                  {busy === h.id && (
                    <span className="absolute inset-0 grid place-items-center bg-black/50 text-white">
                      <Loader2 className="h-6 w-6 animate-spin" />
                    </span>
                  )}
                </button>
                <a href={h.pageUrl} target="_blank" rel="noopener noreferrer" className="mt-1 block truncate text-[11px] text-foreground-muted hover:text-foreground hover:underline max-md:min-h-control">
                  {t('showcase.picture.by', { name: h.by || STOCK_SOURCES[h.source].label, library: STOCK_SOURCES[h.source].label })}
                </a>
              </li>
            ))}
          </ul>
        )
      )}
      <p className="text-xs text-foreground-muted">{t.rich('showcase.picture.freeNote', { pexels: library('pexels'), pixabay: library('pixabay') })}</p>
    </div>
  )
}

function Upload({ own, kind, siteId, busy, run, place, fail }: PaneProps & { own: boolean; kind: 'service' | 'work'; siteId: string | null }) {
  const t = useTranslations('controller.ecom')
  const [over, setOver] = useState(false)
  const take = (file: File | undefined) => {
    if (!file) return
    void run('upload', async () => {
      let image: string
      try {
        image = await uploadShowcaseImage(file, kind, siteId)
      } catch (e) {
        return fail((e as Error).message || t('showcase.upload.failed'))
      }
      await place({ image })
    })
  }
  return (
    <div className="space-y-3">
      {own && <p className="text-sm text-foreground-secondary">{t('showcase.picture.ownNote')}</p>}
      <label
        onDragOver={e => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={e => {
          e.preventDefault()
          setOver(false)
          take(e.dataTransfer.files?.[0])
        }}
        className={`flex min-h-48 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl max-md:rounded-xl border border-dashed p-6 max-md:p-4 text-center transition-colors focus-within:border-accent-500 hover:border-accent-500 ${over ? 'border-accent-500 bg-surface-secondary' : 'border-border-default bg-surface'}`}
      >
        {busy === 'upload' ? <Loader2 className="h-7 w-7 animate-spin text-foreground-muted" /> : <ImageUp className="h-7 w-7 text-foreground-muted" />}
        <span className="text-sm font-semibold text-foreground">{busy === 'upload' ? t('showcase.picture.uploading') : t('showcase.picture.drop')}</span>
        <span className="text-xs text-foreground-muted">{t('showcase.business.logoHint')}</span>
        <input
          type="file"
          accept={ACCEPT}
          className="sr-only"
          disabled={!!busy}
          onChange={e => {
            const f = e.target.files?.[0]
            e.target.value = ''
            take(f)
          }}
        />
      </label>
    </div>
  )
}
