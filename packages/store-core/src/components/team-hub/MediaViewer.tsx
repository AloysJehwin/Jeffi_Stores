'use client'

import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react'
import { portalRoot } from '@/lib/shared/portal-root'
import { arrowStep } from '@/lib/shared/reading-direction'

export interface ViewerItem {
  url: string
  name: string
  type: string
  kind?: string
}

const isVideo = (i: ViewerItem) => i.kind === 'video' || i.type.startsWith('video/')
const btn = 'flex h-10 max-md:h-control w-10 max-md:w-control items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white'

/** Full-screen lightbox over a set of images and videos: arrows and keys to move, Esc to close, focus kept inside. */
export default function MediaViewer({ items, index, onIndex, onClose }: { items: ViewerItem[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const n = items.length
  const item = items[index]
  const move = (d: number) => onIndex((index + d + n) % n)

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    close.current?.focus()
    return () => back?.focus?.()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = arrowStep(e.key, box.current ?? document.documentElement)
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      } else if (step && n > 1) move(step)
      else if (e.key === 'Tab' && box.current) {
        const f = [...box.current.querySelectorAll<HTMLElement>('button, a[href], video[controls]')].filter(x => !x.hasAttribute('disabled'))
        if (!f.length) return
        const first = f[0]
        const last = f[f.length - 1]
        const cur = document.activeElement
        if (!box.current.contains(cur)) {
          e.preventDefault()
          first.focus()
        } else if (e.shiftKey && cur === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && cur === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  })

  if (!item) return null
  return createPortal(
    <div ref={box} role="dialog" aria-modal="true" aria-label="Media viewer" className="fixed inset-0 z-[100] flex flex-col bg-black/90" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="flex shrink-0 items-center gap-2 px-3 py-2 text-white">
        <p className="min-w-0 flex-1 truncate text-sm font-medium" title={item.name}>{item.name}</p>
        <span className="shrink-0 text-xs tabular-nums text-white/80" aria-live="polite">{`${index + 1} of ${n}`}</span>
        <a href={item.url} download={item.name} target="_blank" rel="noopener noreferrer" aria-label="Download" title="Download" className={btn}>
          <Download className="h-5 w-5" aria-hidden />
        </a>
        <button ref={close} type="button" aria-label="Close" title="Close" onClick={onClose} className={btn}>
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4 sm:px-14" onClick={e => e.target === e.currentTarget && onClose()}>
        {n > 1 && (
          <button type="button" aria-label="Previous" onClick={() => move(-1)} className={`${btn} absolute start-2 top-1/2 -translate-y-1/2`}>
            <ChevronLeft className="h-6 w-6" aria-hidden />
          </button>
        )}
        {isVideo(item) ? (
          <video key={item.url} src={item.url} controls autoPlay playsInline className="max-h-full max-w-full rounded-lg bg-black" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={item.url} src={item.url} alt={item.name} className="max-h-full max-w-full rounded-lg object-contain" />
        )}
        {n > 1 && (
          <button type="button" aria-label="Next" onClick={() => move(1)} className={`${btn} absolute end-2 top-1/2 -translate-y-1/2`}>
            <ChevronRight className="h-6 w-6" aria-hidden />
          </button>
        )}
      </div>
    </div>,
    portalRoot()
  )
}
