'use client'

import { useEffect, useRef, useState } from 'react'
import { Mic, Pause, Play } from 'lucide-react'
import { clockTime } from './upload'

const RATES = [1, 1.5, 2]

/** Play/pause, a scrubbable bar, elapsed over total; voice notes add a mic badge and a 1x/1.5x/2x speed. */
export default function AudioPlayer({ src, name, duration, voice = false }: { src: string; name: string; duration?: number | null; voice?: boolean }) {
  const el = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [at, setAt] = useState(0)
  const [total, setTotal] = useState(duration ?? 0)
  const [rate, setRate] = useState(1)

  useEffect(() => {
    try {
      if (el.current) el.current.playbackRate = rate
    } catch {}
  }, [rate])

  const toggle = () => {
    const a = el.current
    if (!a) return
    if (a.paused) void a.play?.()?.catch?.(() => setPlaying(false))
    else a.pause()
  }

  return (
    <div className="flex w-64 max-w-full items-center gap-2 rounded-xl bg-surface-secondary/80 px-2 py-1.5" role="group" aria-label={voice ? 'Voice note' : `Audio: ${name}`}>
      <audio
        ref={el}
        src={src || undefined}
        // Nothing fetched until played: the stored duration stands in.
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          setAt(0)
        }}
        onTimeUpdate={e => setAt(e.currentTarget.currentTime)}
        onLoadedMetadata={e => Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0 && setTotal(e.currentTarget.duration)}
      />
      <button type="button" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} className="flex h-9 max-md:h-control w-9 max-md:w-control shrink-0 items-center justify-center rounded-full bg-primary-500 text-white hover:bg-primary-600">
        {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
      </button>
      <div className="min-w-0 flex-1">
        <input
          type="range"
          aria-label="Seek"
          min={0}
          max={Math.max(total, 1)}
          step={0.1}
          value={Math.min(at, Math.max(total, 1))}
          onChange={e => {
            const v = Number(e.target.value)
            try {
              if (el.current) el.current.currentTime = v
            } catch {}
            setAt(v)
          }}
          className="block h-1.5 w-full cursor-pointer accent-primary-500"
        />
        <div className="mt-0.5 flex items-center justify-between text-[10px] tabular-nums text-foreground-muted">
          <span>{`${clockTime(at)} / ${clockTime(total)}`}</span>
          {!voice && <span className="max-w-[7rem] truncate">{name}</span>}
        </div>
      </div>
      {voice && (
        <>
          <button type="button" onClick={() => setRate(r => RATES[(RATES.indexOf(r) + 1) % RATES.length])} aria-label={`Speed ${rate}x`} className="h-6 max-md:relative max-md:hit-44 shrink-0 rounded-full bg-surface px-2 text-[10px] font-semibold tabular-nums text-foreground-secondary hover:bg-surface-elevated">
            {`${rate}x`}
          </button>
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-500/15 text-primary-600 dark:text-primary-300" title="Voice note">
            <Mic className="h-3.5 w-3.5" aria-hidden />
          </span>
        </>
      )}
    </div>
  )
}
