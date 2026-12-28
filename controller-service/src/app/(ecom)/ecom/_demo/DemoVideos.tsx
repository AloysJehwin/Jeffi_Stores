'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Maximize2, Play, Volume2, VolumeX } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanPlayVideo } from '@/components/visitor/media/StoreMedia'
import type { DemoFilm } from './demo-videos'

// Product films: each plays muted while on screen. Sound is on for at most one film; turning it on starts that film
// from the top and mutes the rest. Reduced motion and Save-Data get the poster and a play button. A film below the
// fold fetches nothing, poster included, until it comes near the screen.

interface Sound {
  loud: string | null
  setLoud: (id: string | null) => void
}

const SoundContext = createContext<Sound | null>(null)

export function FilmSound({ children }: { children: ReactNode }) {
  const [loud, setLoud] = useState<string | null>(null)
  const value = useMemo(() => ({ loud, setLoud }), [loud])
  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>
}

const mins = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

// H.264 first: four VP9 films starting together hit decode errors in Chrome, MP4 doesn't. WebM if MP4 can't play.
const sources = (film: DemoFilm, el: HTMLVideoElement) =>
  [
    [film.mp4, 'video/mp4'],
    [film.webm, 'video/webm'],
  ]
    .filter(([, type]) => el.canPlayType(type))
    .map(([src]) => src)

function useFilm(film: DemoFilm, eager = false) {
  const ref = useRef<HTMLVideoElement>(null)
  const sound = useContext(SoundContext)
  const autoplay = useCanPlayVideo()
  const loud = sound?.loud === film.id
  const [near, setNear] = useState(eager)
  const [visible, setVisible] = useState(false)
  const [asked, setAsked] = useState(false)
  const [failed, setFailed] = useState(false)
  const want = useRef(false)
  const retry = useRef({ at: 0, again: true })

  const start = useCallback(
    (el: HTMLVideoElement) => {
      if (el.getAttribute('src')) return
      const list = sources(film, el)
      if (list.length) el.src = list[0]
      else setFailed(true)
    },
    [film]
  )

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') return setNear(true)
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        setNear(true)
        io.disconnect()
      },
      { rootMargin: '400px 0px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting && e.intersectionRatio >= 0.35), { threshold: [0, 0.35, 0.7] })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (near && ref.current) start(ref.current)
  }, [near, start])

  const play = useCallback(
    (el: HTMLVideoElement) =>
      el.play().catch((e: unknown) => {
        if ((e as Error)?.name === 'NotAllowedError') setAsked(false)
      }),
    []
  )

  useEffect(() => {
    const el = ref.current
    want.current = visible && (autoplay || asked || loud) && !failed
    if (!el || failed) return
    el.muted = !loud
    if (!want.current) return el.pause()
    start(el)
    play(el)
  }, [visible, autoplay, asked, loud, failed, start, play])

  // A source that fails is loaded once more, then the other format, before the placeholder shows; playback resumes
  // where it stopped.
  const onError = () => {
    const el = ref.current
    if (!el) return
    const list = sources(film, el)
    const r = retry.current
    if (r.again) r.again = false
    else {
      r.at += 1
      r.again = true
    }
    if (r.at >= list.length) return setFailed(true)
    const time = el.currentTime
    window.setTimeout(() => {
      el.src = list[r.at]
      el.load()
      if (time) el.addEventListener('loadedmetadata', () => (el.currentTime = time), { once: true })
      if (want.current) play(el)
    }, 500)
  }

  const toggle = () => {
    const el = ref.current
    if (!el || !sound) return
    if (loud) return sound.setLoud(null)
    setNear(true)
    start(el)
    el.currentTime = 0
    el.muted = false
    setAsked(true)
    sound.setLoud(film.id)
    el.play().catch((e: unknown) => {
      if ((e as Error)?.name !== 'AbortError') sound.setLoud(null)
    })
  }

  const expand = () => {
    const el = ref.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
    if (!el) return
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {})
    else el.webkitEnterFullscreen?.()
  }

  // A film with sound plays once, then carries on looping muted.
  const onEnded = () => {
    const el = ref.current
    if (!el) return
    if (loud) sound?.setLoud(null)
    el.currentTime = 0
    el.play().catch(() => {})
  }

  const playing = visible && (autoplay || asked || loud) && !failed
  return { ref, near, loud, playing, failed, onError, toggle, expand, onEnded, poster: !autoplay && !asked && !loud }
}

// i18n-keys: controller.ecom.demo.films.*
function FilmVideo({ film, f, className }: { film: DemoFilm; f: ReturnType<typeof useFilm>; className: string }) {
  const t = useTranslations('controller.ecom')
  return (
    <video
      ref={f.ref}
      className={className}
      poster={f.near ? film.poster : undefined}
      muted
      playsInline
      loop={!f.loud}
      preload="metadata"
      onEnded={f.onEnded}
      onError={f.onError}
      aria-label={t(`demo.films.${film.id}.title`)}
    />
  )
}

function SoundButton({ f, title, big }: { f: ReturnType<typeof useFilm>; title: string; big?: boolean }) {
  const t = useTranslations('controller.ecom')
  const Icon = f.loud ? Volume2 : VolumeX
  return (
    <button
      type="button"
      onClick={f.toggle}
      aria-pressed={f.loud}
      aria-label={f.loud ? t('demo.videos.mute', { title }) : t('demo.videos.playNamedWithSound', { title })}
      className={`inline-flex items-center gap-2 rounded-full bg-black/65 text-white backdrop-blur-sm transition hover:bg-black/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${big ? 'h-control px-4 text-sm font-semibold' : 'h-control w-control justify-center md:h-9 md:w-9'}`}
    >
      <Icon className={big ? 'h-4 w-4' : 'h-4 w-4'} aria-hidden />
      {big && <span>{f.loud ? t('demo.videos.soundOn') : t('demo.videos.playWithSound')}</span>}
    </button>
  )
}

function PlayOverlay({ f, title }: { f: ReturnType<typeof useFilm>; title: string }) {
  const t = useTranslations('controller.ecom')
  if (!f.poster) return null
  return (
    <button type="button" onClick={f.toggle} aria-label={t('demo.videos.playNamed', { title })} className="absolute inset-0 flex items-center justify-center bg-black/10">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/90 text-foreground shadow-lg">
        <Play className="h-7 w-7 translate-x-0.5" aria-hidden />
      </span>
    </button>
  )
}

/** The overview film beside the hero copy. */
export function HeroFilm({ film }: { film: DemoFilm }) {
  const t = useTranslations('controller.ecom')
  const f = useFilm(film, true)
  const title = t(`demo.films.${film.id}.title`)
  return (
    <figure className="relative overflow-hidden rounded-[1.25rem] sm:rounded-[2rem] border border-border-secondary org-chrome shadow-2xl shadow-black/[0.12]">
      <div className="relative aspect-video bg-black">
        <FilmVideo film={film} f={f} className="absolute inset-0 h-full w-full object-cover" />
        {f.failed ? (
          <div className="absolute inset-0 flex items-center justify-center org-frame text-sm text-foreground-muted">{t('demo.videos.onItsWay')}</div>
        ) : (
          <>
            <PlayOverlay f={f} title={title} />
            <div className="absolute bottom-3 end-3 flex items-center gap-2 sm:bottom-4 sm:end-4">
              <SoundButton f={f} title={title} big />
              <button
                type="button"
                onClick={f.expand}
                aria-label={t('demo.videos.fullScreen', { title })}
                className="inline-flex h-11 max-md:h-control w-11 max-md:w-control items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm transition hover:bg-black/80"
              >
                <Maximize2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </>
        )}
      </div>
      <figcaption className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <span className="font-display font-bold text-sm sm:text-base text-foreground">{title}</span>
        <span className="font-mono text-xs text-foreground-muted">{mins(film.length)}</span>
      </figcaption>
    </figure>
  )
}

function FilmTile({ film }: { film: DemoFilm }) {
  const t = useTranslations('controller.ecom')
  const f = useFilm(film)
  const title = t(`demo.films.${film.id}.title`)
  return (
    <figure className="group flex flex-col overflow-hidden rounded-[1.25rem] border border-border-secondary org-chrome">
      <div className="relative aspect-video bg-black">
        <FilmVideo film={film} f={f} className="absolute inset-0 h-full w-full cursor-pointer object-cover" />
        {f.failed ? (
          <div className="absolute inset-0 flex items-center justify-center org-frame text-xs text-foreground-muted">{t('demo.videos.comingSoon')}</div>
        ) : (
          <>
            <PlayOverlay f={f} title={title} />
            <div className="absolute bottom-2.5 end-2.5 flex gap-2">
              <SoundButton f={f} title={title} />
              <button
                type="button"
                onClick={f.expand}
                aria-label={t('demo.videos.fullScreen', { title })}
                className="inline-flex h-control w-control items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm transition hover:bg-black/80 md:h-9 md:w-9"
              >
                <Maximize2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </>
        )}
      </div>
      <figcaption className="flex flex-1 flex-col gap-1 px-4 py-3.5">
        <span className="flex items-center justify-between gap-2">
          <span className="font-display font-bold text-base text-foreground">{title}</span>
          <span className="shrink-0 font-mono text-[11px] text-foreground-muted">{mins(film.length)}</span>
        </span>
        <span className="text-sm text-foreground-secondary leading-snug">{t(`demo.films.${film.id}.blurb`)}</span>
      </figcaption>
    </figure>
  )
}

/** Films in a grid: three to a row on desktop, or two. */
export function FilmRow({ films, cols = 3 }: { films: DemoFilm[]; cols?: 2 | 3 }) {
  return (
    <div className={`grid grid-cols-1 gap-4 sm:gap-5 ${cols === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
      {films.map(film => (
        <FilmTile key={film.id} film={film} />
      ))}
    </div>
  )
}
