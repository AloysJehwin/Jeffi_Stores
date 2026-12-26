'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check, Loader2, Play } from 'lucide-react'
import { arrowStep } from '@/lib/shared/reading-direction'

// What an AI pop-up has made, to choose from: a large look at the chosen one over a strip of them all. A press only
// chooses. The words are props because the Showcase editor has its own.

export interface MediaChoice {
  id: string
  url: string
  /** A smaller copy for the strip. */
  thumb?: string | null
  /** What it shows. */
  alt?: string
  /** Px; read from the file when the maker doesn't say. */
  width?: number
  height?: number
  /** Width / height until the file is read. */
  ratio?: number
  /** Cut out on a transparent background. */
  cutout?: boolean
  video?: boolean
  poster?: string | null
}

interface Props {
  /** On the strip, to send the focus there. */
  id?: string
  /** Newest first. */
  items: MediaChoice[]
  /** How many of them the last round made; the others stand under "Earlier". */
  fresh: number
  /** Ids in the order they were chosen. */
  chosen: string[]
  onChosen: (ids: string[]) => void
  /** How many can be chosen: one is a radio group, more are checkboxes. */
  max?: number
  /** The round being made: how many, their width / height, and how far it is. */
  making?: { places: number; ratio: number; note?: ReactNode } | null
  /** Double click, where one can be chosen. */
  onUse?: (ids: string[]) => void
  words: {
    group: string
    earlier: string
    nth: (n: number, total: number) => string
    size: (width: number, height: number) => string
  }
  /** Beside the size: what it cost. */
  note?: ReactNode
}

const GRID = 'grid grid-cols-4 gap-2 sm:grid-cols-6'
// Shows the transparency of a cut-out.
const CHECKER = { backgroundImage: 'repeating-conic-gradient(#e5e7eb 0% 25%, #fff 0% 50%)', backgroundSize: '16px 16px' }

export default function MediaChoices({ id, items, fresh, chosen, onChosen, max = 1, making, onUse, words, note }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const earlierId = useId()
  const [pressed, setPressed] = useState<string | null>(null)
  const [read, setRead] = useState<Record<string, readonly [number, number]>>({})
  const several = max > 1
  const busy = !!making

  // The form that was just sent may be scrolled to; its pictures come above it.
  useEffect(() => {
    if (busy) root.current?.scrollIntoView?.({ block: 'nearest' })
  }, [busy])

  const at = (want: string | null | undefined) => items.findIndex(i => i.id === want)
  const look = [at(chosen[chosen.length - 1]), at(pressed), 0].find(i => i >= 0 && i < items.length)
  const shown = look === undefined ? null : items[look]
  const name = (i: number) => words.nth(i + 1, items.length)
  const size = shown && (shown.width && shown.height ? ([shown.width, shown.height] as const) : read[shown.id])
  const ratio = (size ? size[0] / size[1] : shown ? shown.ratio : making?.ratio) || 1
  const measured = (width: number, height: number) => {
    if (shown && width && height) setRead(r => ({ ...r, [shown.id]: [width, height] }))
  }

  const press = (item: MediaChoice) => {
    setPressed(item.id)
    if (!several) onChosen([item.id])
    else onChosen(chosen.includes(item.id) ? chosen.filter(c => c !== item.id) : [...chosen, item.id])
  }
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const tiles = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role=radio]'))
    const here = tiles.indexOf(document.activeElement as HTMLElement)
    const step = arrowStep(e.key, e.currentTarget) || (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0)
    const to = step ? (here + step + tiles.length) % tiles.length : e.key === 'Home' ? 0 : e.key === 'End' ? tiles.length - 1 : -1
    if (here < 0 || to < 0) return
    e.preventDefault()
    tiles[to].focus()
    onChosen([items[to].id])
  }

  const tile = (item: MediaChoice, i: number) => {
    const order = chosen.indexOf(item.id)
    const on = order >= 0
    return (
      <button
        key={item.id}
        type="button"
        role={several ? 'checkbox' : 'radio'}
        aria-checked={on}
        aria-label={name(i)}
        // Tab stops once in a radio group; the arrows move inside it.
        tabIndex={several || on || (!chosen.length && i === 0) ? 0 : -1}
        disabled={several && !on && chosen.length >= max}
        onClick={() => press(item)}
        onDoubleClick={several ? undefined : () => onUse?.([item.id])}
        className={`relative aspect-square overflow-hidden rounded-lg border-2 bg-surface-secondary transition-colors disabled:opacity-40 ${on ? 'border-accent-500 ring-2 ring-accent-500' : 'border-border-default hover:border-accent-400'}`}
      >
        {item.video && !item.poster ? (
          <video src={item.url} muted playsInline preload="metadata" tabIndex={-1} className="h-full w-full object-contain" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.thumb || item.poster || item.url} alt="" style={item.cutout ? CHECKER : undefined} className="h-full w-full object-contain" />
        )}
        {item.video && (
          <span className="absolute inset-0 grid place-items-center text-white">
            <Play className="h-6 w-6 rounded-full bg-black/55 p-1" />
          </span>
        )}
        {on && (
          <span className="absolute end-1 top-1 inline-flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-full bg-accent-500 px-0.5 text-xs font-bold text-white">
            <Check className="h-3.5 w-3.5" />
            {chosen.length > 1 && <span className="pe-1">{order + 1}</span>}
          </span>
        )}
      </button>
    )
  }

  const first = busy ? 0 : Math.min(fresh, items.length)
  const places = making?.places ?? 0
  return (
    <div ref={root} className="scroll-mt-5 space-y-2">
      <div
        style={{ aspectRatio: String(ratio), width: `min(100%, calc(45vh * ${ratio}))`, ...(shown?.cutout ? CHECKER : {}) }}
        className="mx-auto grid place-items-center overflow-hidden rounded-lg border border-border-default bg-surface-secondary"
      >
        {!shown ? (
          <span className="flex items-center gap-2 p-3 text-xs text-foreground-muted">
            <Loader2 className="h-5 w-5 shrink-0 animate-spin" /> {making?.note}
          </span>
        ) : shown.video ? (
          <video
            key={shown.id}
            src={shown.url}
            poster={shown.poster ?? undefined}
            controls
            playsInline
            preload="metadata"
            aria-label={shown.alt || name(look!)}
            onLoadedMetadata={e => measured(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
            className="h-full w-full bg-black object-contain"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={shown.id} src={shown.url} alt={shown.alt || name(look!)} onLoad={e => measured(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} className="h-full w-full object-contain" />
        )}
      </div>
      {shown && (
        <div className="flex flex-wrap justify-between gap-x-3 text-xs text-foreground-muted">
          <span>{size && words.size(size[0], size[1])}</span>
          {note}
        </div>
      )}
      {shown && making?.note && (
        <p className="flex items-center gap-2 text-xs text-foreground-muted">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> {making.note}
        </p>
      )}
      {(items.length + places > 1 || (items.length > 0 && !chosen.length)) && (
        <div id={id} role={several ? 'group' : 'radiogroup'} aria-label={words.group} onKeyDown={several ? undefined : move} className="space-y-2">
          <div className={GRID}>
            {Array.from({ length: places }, (_, i) => (
              <span key={`place-${i}`} aria-hidden className="grid aspect-square place-items-center rounded-lg bg-surface-secondary motion-safe:animate-pulse">
                <Loader2 className="h-4 w-4 animate-spin text-foreground-muted" />
              </span>
            ))}
            {items.slice(0, first).map(tile)}
          </div>
          {first < items.length && (
            <div role="group" aria-labelledby={earlierId} className="space-y-1">
              <p id={earlierId} className="text-xs font-medium text-foreground-secondary">
                {words.earlier}
              </p>
              <div className={GRID}>{items.slice(first).map((item, i) => tile(item, first + i))}</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
