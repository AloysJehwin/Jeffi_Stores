'use client'

import { useEffect, useRef, useState } from 'react'

// A page drawn at a phone's or a computer's width and scaled into the box, only to look at (opened large to use).

export const FRAMES = { phone: { width: 390, height: 844 }, computer: { width: 1280, height: 800 } } as const
export type FrameKind = keyof typeof FRAMES

export default function DesignFrame({ src, title, kind = 'computer' }: { src: string; title: string; kind?: FrameKind }) {
  const { width, height } = FRAMES[kind]
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  const [painted, setPainted] = useState(false)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const watch = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / width))
    watch.observe(el)
    return () => watch.disconnect()
  }, [width])
  useEffect(() => setPainted(false), [src, width])

  return (
    <div ref={box} className={`relative w-full overflow-hidden rounded-xl border border-border-default bg-surface-secondary [contain:paint] ${kind === 'phone' ? 'mx-auto max-w-[16rem]' : ''}`} style={{ aspectRatio: `${width} / ${height}` }}>
      {!painted && <div aria-hidden className="ecom-shimmer absolute inset-0" />}
      {scale > 0 && (
        <iframe
          src={src}
          title={title}
          tabIndex={-1}
          loading="lazy"
          sandbox="allow-scripts allow-same-origin"
          onLoad={() => setPainted(true)}
          className={`pointer-events-none absolute start-0 top-0 origin-top-left rtl:origin-top-right border-0 bg-white transition-opacity duration-500 ${painted ? 'opacity-100' : 'opacity-0'}`}
          style={{ width, height, transform: `scale(${scale})` }}
        />
      )}
    </div>
  )
}
