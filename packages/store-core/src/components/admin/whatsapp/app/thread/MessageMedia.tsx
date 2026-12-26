'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Download, ExternalLink, File as FileIcon, FileSpreadsheet, FileText, MapPin, Pause, Play, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useActionToast } from '@/components/admin/kit/toast'
import OpsApiScope from './OpsApiScope'
import TemplatePicker from '@/components/admin/support/TemplatePicker'
import { fileSize } from '@/components/chat/format'
import { isSticker } from '@/components/chat/AttachmentView'
import { useNearView } from '@/components/chat/useNearView'
import type { ContactsPayload, LocationPayload, SupportAttachment } from '@/lib/support/types'
import { clockLabel, downloadHref, wa } from './api'

export type MediaView = { kind: 'images'; items: SupportAttachment[]; index: number } | { kind: 'pdf'; item: SupportAttachment }

const BARS = 36
const RATES = [1, 1.5, 2]

/** `n` bars (0.12..1) from the loudest sample in each slice of the decoded audio. */
export function peaksOf(data: ArrayLike<number>, n = BARS): number[] {
  if (!data.length) return []
  const size = Math.max(1, Math.floor(data.length / n))
  const raw: number[] = []
  for (let i = 0; i < n; i++) {
    let max = 0
    for (let j = i * size; j < Math.min(data.length, (i + 1) * size); j++) max = Math.max(max, Math.abs(data[j]))
    raw.push(max)
  }
  const top = Math.max(...raw, 0.0001)
  return raw.map(v => Math.max(0.12, v / top))
}

/** The pane-sized (or inline, without an `onView` host) enlarged image / PDF view. */
export function MediaViewer({ view, onClose, onChange, inline }: { view: MediaView; onClose: () => void; onChange: (v: MediaView) => void; inline?: boolean }) {
  const t = useTranslations('admin.customers')
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [onClose])
  const item = view.kind === 'pdf' ? view.item : view.items[view.index]
  const many = view.kind === 'images' && view.items.length > 1
  const step = (d: number) => view.kind === 'images' && onChange({ ...view, index: (view.index + d + view.items.length) % view.items.length })
  return (
    <div role="dialog" aria-label={item.name} className={inline ? 'mt-1.5 rounded-lg overflow-hidden border border-border-default bg-surface flex flex-col h-80 w-full' : 'absolute inset-0 z-30 bg-surface flex flex-col'}>
      <div className="shrink-0 flex items-center gap-2 px-3 h-11 border-b border-border-default text-foreground">
        <span className="flex-1 min-w-0 truncate text-sm font-medium">{item.name}</span>
        {view.kind === 'images' && many && <span className="text-[11px] text-foreground-muted tabular-nums">{view.index + 1} / {view.items.length}</span>}
        <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={t('waThread.media.openNewTab')} title={t('waThread.media.openNewTab')} className="h-control w-control rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary">
          <ExternalLink className="w-4 h-4" />
        </a>
        <a href={downloadHref(item.url)} download aria-label={t('waThread.media.download')} title={t('waThread.media.download')} className="h-control w-control rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary">
          <Download className="w-4 h-4" />
        </a>
        <button type="button" onClick={onClose} aria-label={t('waThread.media.closePreview')} title={t('waThread.media.close')} className="h-control w-control rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="relative flex-1 min-h-0 bg-black/5 flex items-center justify-center">
        {view.kind === 'pdf' ? (
          <iframe src={item.url} title={item.name} className="w-full h-full bg-white" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.url} alt={item.name} className="max-w-full max-h-full object-contain" />
        )}
        {many && (
          <>
            <button type="button" onClick={() => step(-1)} aria-label={t('waThread.media.previousImage')} className="absolute start-2 top-1/2 -translate-y-1/2 h-9 w-9 max-md:size-control rounded-full bg-surface-elevated text-foreground shadow flex items-center justify-center max-md:hit-44">
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button type="button" onClick={() => step(1)} aria-label={t('waThread.media.nextImage')} className="absolute end-2 top-1/2 -translate-y-1/2 h-9 w-9 max-md:size-control rounded-full bg-surface-elevated text-foreground shadow flex items-center justify-center max-md:hit-44">
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}

/** Voice note: play / pause, a waveform drawn from the decoded audio (plain bar when it can't be), speed, length, AI transcript. */
export function VoiceNote({ a }: { a: SupportAttachment }) {
  const t = useTranslations('admin.customers')
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [dur, setDur] = useState(a.duration ?? 0)
  const [rate, setRate] = useState(1)
  const [peaks, setPeaks] = useState<number[] | null>(null)
  const [open, setOpen] = useState(false)
  // The waveform needs the whole file: fetch it only for a note near the screen, not for all of the history.
  const box = useRef<HTMLDivElement>(null)
  const near = useNearView(box)

  useEffect(() => {
    let dead = false
    const Ctx = typeof window !== 'undefined' ? window.AudioContext || (window as any).webkitAudioContext : undefined
    if (!near || !Ctx || a.url === '#' || (a.size && a.size > 6 * 1024 * 1024)) return
    let ctx: AudioContext | null = null
    try {
      ctx = new Ctx()
    } catch {
      return
    }
    fetch(a.url)
      .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('audio'))))
      .then(buf => ctx!.decodeAudioData(buf))
      .then(decoded => {
        if (dead) return
        setPeaks(peaksOf(decoded.getChannelData(0)))
        if (!a.duration && decoded.duration) setDur(decoded.duration)
      })
      .catch(() => {})
      .finally(() => {
        try {
          ctx?.close?.()?.catch?.(() => {})
        } catch {
          /* already closed */
        }
      })
    return () => {
      dead = true
    }
  }, [near, a.url, a.size, a.duration])

  const toggle = () => {
    const el = audio.current
    if (!el) return
    if (el.paused) Promise.resolve(el.play()).catch(() => {})
    else el.pause()
  }
  const cycle = () => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length]
    setRate(next)
    if (audio.current) audio.current.playbackRate = next
  }
  const seek = (frac: number) => {
    const el = audio.current
    if (!el || !(el.duration > 0)) return
    el.currentTime = Math.min(1, Math.max(0, frac)) * el.duration
  }
  const shown = progress > 0 && dur ? dur * progress : dur

  return (
    <div ref={box} className="w-full">
      <div className="flex items-center gap-2">
        <button type="button" onClick={toggle} aria-label={playing ? t('waThread.media.pauseVoice') : t('waThread.media.playVoice')} className="shrink-0 h-9 max-md:h-control w-9 max-md:w-control rounded-full bg-primary-500 hover:bg-primary-600 text-white flex items-center justify-center">
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ms-0.5" />}
        </button>
        <div
          dir="ltr"
          role="slider"
          tabIndex={0}
          aria-label={t('waThread.media.voicePosition')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          onClick={e => {
            const r = e.currentTarget.getBoundingClientRect()
            seek((e.clientX - r.left) / (r.width || 1))
          }}
          onKeyDown={e => {
            if (e.key === 'ArrowRight') seek(progress + 0.05)
            if (e.key === 'ArrowLeft') seek(progress - 0.05)
          }}
          className="flex-1 min-w-0 h-8 cursor-pointer flex items-center"
        >
          {peaks ? (
            <div data-testid="waveform" className="flex items-center gap-[2px] w-full h-full">
              {peaks.map((p, i) => (
                <span key={i} style={{ height: `${Math.round(6 + p * 22)}px` }} className={`flex-1 rounded-full ${i / peaks.length < progress ? 'bg-primary-600 dark:bg-primary-400' : 'bg-foreground-muted opacity-40'}`} />
              ))}
            </div>
          ) : (
            <div data-testid="plain-bar" className="w-full h-1.5 rounded-full bg-surface-secondary overflow-hidden">
              <div className="h-full bg-primary-500" style={{ width: `${progress * 100}%` }} />
            </div>
          )}
        </div>
        <button type="button" onClick={cycle} aria-label={t('waThread.media.speed', { rate: String(rate) })} className="shrink-0 h-6 min-w-[2.25rem] px-1.5 rounded-full bg-surface-secondary text-foreground-secondary text-[11px] font-semibold tabular-nums whitespace-nowrap max-md:relative max-md:hit-44">
          {rate}x
        </button>
      </div>
      <div className="flex items-center justify-between ps-11 pe-1 mt-0.5">
        <span className="text-[11px] text-foreground-muted tabular-nums">{dur || progress ? clockLabel(shown) : '0:00'}</span>
        {a.transcript && (
          <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className="inline-flex items-center gap-1 text-[11px] font-medium text-foreground-muted hover:underline max-md:min-h-control">
            {t('waThread.media.transcript')} <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>
      {a.transcript && open && <p className="mt-1 text-xs whitespace-pre-wrap break-words text-foreground-secondary">{a.transcript}</p>}
      <audio
        ref={audio}
        src={a.url === '#' ? undefined : a.url}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          setProgress(0)
        }}
        onLoadedMetadata={e => Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0 && setDur(e.currentTarget.duration)}
        onTimeUpdate={e => setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)}
      />
    </div>
  )
}

const docIcon = (a: SupportAttachment) => {
  if (/\.(xlsx?|csv)$/i.test(a.name)) return { Icon: FileSpreadsheet, tone: 'text-emerald-600 dark:text-emerald-400' }
  if (a.kind === 'pdf') return { Icon: FileText, tone: 'text-red-500' }
  if (a.kind === 'doc') return { Icon: FileText, tone: 'text-sky-600 dark:text-sky-400' }
  return { Icon: FileIcon, tone: 'text-foreground-muted' }
}

export function DocTile({ a, previewing, onPreview }: { a: SupportAttachment; previewing?: boolean; onPreview?: () => void }) {
  const t = useTranslations('admin.customers')
  const { Icon, tone } = docIcon(a)
  return (
    <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-border-default bg-surface text-foreground min-w-0 w-full">
      <Icon className={`w-6 h-6 shrink-0 ${tone}`} />
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium truncate" title={a.name}>{a.name}</span>
        <span className="block text-[10px] text-foreground-muted">{a.kind === 'pdf' ? 'PDF' : a.mime.split('/')[1]?.toUpperCase().slice(0, 8) || t('waThread.media.file')} · {fileSize(a.size)}</span>
      </span>
      {a.kind === 'pdf' && onPreview && (
        <button type="button" onClick={onPreview} aria-pressed={!!previewing} className="shrink-0 h-7 max-md:h-control px-2 rounded-md border border-border-default text-[11px] font-medium text-foreground-secondary hover:bg-surface-secondary whitespace-nowrap">
          {previewing ? t('waThread.media.hide') : t('waThread.media.preview')}
        </button>
      )}
      <a href={downloadHref(a.url)} download aria-label={t('waThread.media.downloadNamed', { name: a.name })} title={t('waThread.media.download')} className="shrink-0 h-7 max-md:h-control w-7 max-md:w-control rounded-md flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
        <Download className="w-4 h-4" />
      </a>
    </div>
  )
}

export function LocationCard({ p }: { p: LocationPayload }) {
  const t = useTranslations('admin.customers')
  const href = `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`
  return (
    <div className="w-full rounded-lg border border-border-default bg-surface text-foreground overflow-hidden">
      <div className="h-16 bg-surface-secondary flex items-center justify-center text-red-500">
        <MapPin className="w-7 h-7" />
      </div>
      <div className="px-3 py-2 space-y-0.5">
        <p className="text-sm font-medium break-words">{p.name || t('waThread.media.sharedLocation')}</p>
        {p.address && <p className="text-xs text-foreground-secondary break-words">{p.address}</p>}
        <p className="text-[11px] text-foreground-muted tabular-nums">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</p>
        <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary-600 dark:text-primary-400 hover:underline">
          {t('waThread.media.openMaps')} <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  )
}

/** Shared contacts; "Message on WhatsApp" opens the template chooser inline (a new chat starts with a template). */
export function ContactCards({ p, canWrite = true }: { p: ContactsPayload; canWrite?: boolean }) {
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const [target, setTarget] = useState<{ name: string; phone: string } | null>(null)
  const [started, setStarted] = useState<Record<string, string>>({})
  const start = async (slug: string, variables: Record<string, string>) => {
    if (!target) return false
    const r = await wa.api('new-chat', 'POST', { phone: target.phone, name: target.name, slug, variables })
    if (!r.ok || !r.data?.sessionId) {
      toast.error(r.error ?? t('waThread.media.startFailed'))
      return false
    }
    setStarted(s => ({ ...s, [target.phone]: r.data.sessionId }))
    setTarget(null)
    toast.success(t('waThread.media.chatStarted'))
    return true
  }
  return (
    <div className="space-y-1.5 w-full">
      {p.contacts.map((c, i) => (
        <div key={`${c.name}:${i}`} className="rounded-lg border border-border-default bg-surface text-foreground px-3 py-2">
          <div className="flex items-center gap-2.5">
            <span className="shrink-0 h-8 w-8 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 text-sm font-semibold flex items-center justify-center">{(c.name || '?').trim().charAt(0).toUpperCase()}</span>
            <span className="min-w-0 flex-1 text-sm font-medium truncate">{c.name}</span>
          </div>
          <ul className="mt-1.5 space-y-1">
            {c.phones.map(ph => (
              <li key={ph} className="flex items-center gap-2 text-xs">
                <span className="flex-1 min-w-0 truncate text-foreground-secondary tabular-nums">{ph}</span>
                {started[ph] ? (
                  <a href={`${ap('/admin/whatsapp')}?c=${started[ph]}`} className="shrink-0 font-medium text-primary-600 dark:text-primary-400 hover:underline max-md:inline-flex max-md:min-h-control max-md:items-center">{t('waThread.media.openChat')}</a>
                ) : (
                  canWrite && (
                    <button type="button" onClick={() => setTarget(cur => (cur?.phone === ph ? null : { name: c.name, phone: ph }))} aria-expanded={target?.phone === ph} className="shrink-0 h-6 max-md:h-control px-2 rounded-md border border-border-default text-[11px] font-medium text-primary-600 dark:text-primary-400 hover:bg-surface-secondary whitespace-nowrap">
                      {t('waThread.media.messageOnWhatsApp')}
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
          {target && c.phones.includes(target.phone) && (
            <div className="mt-2 -mx-3 -mb-2 rounded-b-lg overflow-hidden">
              <OpsApiScope>
                <TemplatePicker menu="down" customerName={c.name} intro={t('waThread.media.startIntro', { name: c.name })} onSend={start} />
              </OpsApiScope>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

/** A message's files: images in a grid, a video player, voice notes, document tiles and stickers (no bubble chrome). */
export default function MessageMedia({ items, onView }: { items: SupportAttachment[]; mine?: boolean; onView?: (v: MediaView | null) => void }) {
  const t = useTranslations('admin.customers')
  const [local, setLocal] = useState<MediaView | null>(null)
  if (!items.length) return null
  const open = onView ?? setLocal
  const stickers = items.filter(isSticker)
  const images = items.filter(a => a.kind === 'image' && !isSticker(a))
  const rest = items.filter(a => a.kind !== 'image')
  const shown = images.slice(0, 4)
  const extra = images.length - shown.length
  return (
    <div className="space-y-1.5">
      {stickers.map(a => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={a.id} src={a.thumbUrl ?? a.url} alt={a.name || t('waThread.media.sticker')} loading="lazy" decoding="async" width={112} height={112} className="h-28 w-28 object-contain" />
      ))}
      {shown.length > 0 && (
        <div data-testid="image-grid" className={`grid gap-1 w-full ${shown.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {shown.map((a, i) => (
            <button key={a.id} type="button" aria-label={t('waThread.media.openNamed', { name: a.name })} onClick={() => open({ kind: 'images', items: images, index: i })} className="relative block overflow-hidden rounded-lg bg-black/5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={a.thumbUrl ?? a.url}
                alt={a.name}
                loading="lazy"
                decoding="async"
                width={a.width ?? undefined}
                height={a.height ?? undefined}
                className={`w-full object-cover ${shown.length === 1 ? 'max-h-72' : 'h-28'}`}
                style={shown.length === 1 && a.width && a.height ? { aspectRatio: `${a.width} / ${a.height}` } : undefined}
              />
              {extra > 0 && i === shown.length - 1 && <span className="absolute inset-0 bg-black/55 text-white text-xl font-semibold flex items-center justify-center">+{extra}</span>}
            </button>
          ))}
        </div>
      )}
      {rest.map(a =>
        a.kind === 'video' ? (
          <video key={a.id} src={a.url} poster={a.thumbUrl ?? undefined} controls preload="none" className="w-full max-h-72 rounded-lg bg-black" style={a.width && a.height ? { aspectRatio: `${a.width} / ${a.height}` } : { aspectRatio: '16 / 9' }} />
        ) : a.kind === 'audio' ? (
          <VoiceNote key={a.id} a={a} />
        ) : (
          <DocTile key={a.id} a={a} previewing={local?.kind === 'pdf' && local.item.id === a.id} onPreview={() => open(local?.kind === 'pdf' && local.item.id === a.id ? null : { kind: 'pdf', item: a })} />
        )
      )}
      {!onView && local && <MediaViewer view={local} inline onClose={() => setLocal(null)} onChange={setLocal} />}
    </div>
  )
}
