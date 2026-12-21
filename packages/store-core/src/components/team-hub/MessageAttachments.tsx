'use client'

import { useState, type CSSProperties } from 'react'
import { Play } from 'lucide-react'
import AudioPlayer from './AudioPlayer'
import FileCard from './FileCard'
import MediaViewer from './MediaViewer'
import type { ThreadAttachment } from './MessageBubble'
import { clockTime } from './upload'

export const kindOf = (a: Pick<ThreadAttachment, 'kind' | 'type'>): string => a.kind ?? (a.type.startsWith('image/') ? 'image' : a.type.startsWith('video/') ? 'video' : a.type.startsWith('audio/') ? 'audio' : 'file')
const isMedia = (a: ThreadAttachment) => ['image', 'video'].includes(kindOf(a))
// One media item gets a box of its stored shape (no taller than wide), else a fixed 4:3 tile, so a lazy load shifts nothing.
const boxOf = (a: ThreadAttachment): CSSProperties => ({ aspectRatio: a.width && a.height ? `${Math.min(Math.max(a.width / a.height, 1), 3)}` : '4 / 3' })

function Tile({ a, onOpen, className = '', style, more = 0 }: { a: ThreadAttachment; onOpen: () => void; className?: string; style?: CSSProperties; more?: number }) {
  const video = kindOf(a) === 'video'
  return (
    <button type="button" onClick={onOpen} aria-label={more ? `Open ${a.name} and ${more} more` : `Open ${a.name}`} style={style} className={`relative block overflow-hidden bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 ${className}`}>
      {video ? <video src={a.url ? `${a.url}#t=0.1` : undefined} preload="none" muted playsInline className="h-full w-full bg-black object-cover" /> : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={a.url} alt={a.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
      )}
      {video && !more && (
        <span className="absolute inset-0 flex items-center justify-center bg-black/20">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white">
            <Play className="h-5 w-5" aria-hidden />
          </span>
          {a.duration ? <span className="absolute bottom-1 right-1.5 rounded bg-black/60 px-1 text-[10px] tabular-nums text-white">{clockTime(a.duration)}</span> : null}
        </span>
      )}
      {more > 0 && <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-xl font-semibold text-white">{`+${more}`}</span>}
    </button>
  )
}

/** Images and videos as a grid (1, 2, 3 or a 2x2 with a +N tile), then audio and voice notes, then documents. */
export default function MessageAttachments({ attachments }: { attachments: ThreadAttachment[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const media = attachments.filter(isMedia)
  const audio = attachments.filter(a => ['audio', 'voice'].includes(kindOf(a)))
  const files = attachments.filter(a => !isMedia(a) && !['audio', 'voice'].includes(kindOf(a)))
  const round = 'rounded-xl'

  let grid = null
  if (media.length === 1) {
    const a = media[0]
    grid =
      kindOf(a) === 'video' ? (
        <video src={a.url} controls preload="none" playsInline aria-label={a.name} style={boxOf(a)} className="block w-72 max-w-full rounded-xl bg-black object-contain" />
      ) : (
        <Tile a={a} onOpen={() => setOpen(0)} style={boxOf(a)} className={`${round} w-72 max-w-full`} />
      )
  } else if (media.length === 2) {
    grid = (
      <div className="grid aspect-[2/1] w-72 max-w-full grid-cols-2 gap-1 overflow-hidden rounded-xl">
        {media.map((a, i) => <Tile key={a.key ?? a.url} a={a} onOpen={() => setOpen(i)} className="h-full w-full" />)}
      </div>
    )
  } else if (media.length === 3) {
    grid = (
      <div className="grid aspect-[4/3] w-72 max-w-full grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-xl">
        {media.map((a, i) => <Tile key={a.key ?? a.url} a={a} onOpen={() => setOpen(i)} className={`h-full w-full ${i === 0 ? 'row-span-2' : ''}`} />)}
      </div>
    )
  } else if (media.length > 3) {
    grid = (
      <div className="grid aspect-square w-72 max-w-full grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-xl">
        {media.slice(0, 4).map((a, i) => <Tile key={a.key ?? a.url} a={a} onOpen={() => setOpen(i)} className="h-full w-full" more={i === 3 ? media.length - 4 : 0} />)}
      </div>
    )
  }

  return (
    <>
      {grid}
      {audio.map(a => <AudioPlayer key={a.key ?? a.url} src={a.url} name={a.name} duration={a.duration} voice={kindOf(a) === 'voice'} />)}
      {files.map(a => <FileCard key={a.key ?? a.url} name={a.name} size={a.size} type={a.type} url={a.url} />)}
      {open !== null && <MediaViewer items={media} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </>
  )
}
