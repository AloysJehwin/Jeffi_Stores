'use client'

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { motion, useInView, useMotionValue, useReducedMotion, useSpring } from 'motion/react'
import type { ShowcaseStatus } from '@/lib/showcase/types'

// The width the site is laid out at before it is scaled down: a desktop look in a small box.
const WIDTH = 1280
const HEIGHT = 800

/** A drawn stand-in: behind the site until it paints, and in its place while it is not online. */
function Art({ initial, note, loading }: { initial: string; note: string | null; loading: boolean }) {
  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="org-band-burgundy flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
        <span aria-hidden className="font-display text-3xl font-black leading-none" style={{ color: 'var(--org-gold)' }}>{initial}</span>
        <span aria-hidden className="ecom-zari w-24" />
        {note && <span className="max-w-[18rem] text-xs">{note}</span>}
      </div>
      <div aria-hidden className="grid grid-cols-3 gap-2 p-3">
        {[0, 1, 2].map(i => (
          <span key={i} className={`h-6 rounded-lg sm:h-8 ${loading ? 'ecom-shimmer' : 'org-sand'}`} />
        ))}
      </div>
    </div>
  )
}

/** The site itself, scaled to the box. Only to look at: `url` is the owner's preview address, which is not counted. */
export function LiveFrame({ url, name, status }: { url: string; name: string; status: ShowcaseStatus }) {
  const t = useTranslations('controller.ecom')
  const box = useRef<HTMLDivElement>(null)
  const near = useInView(box, { once: true, margin: '200px' })
  const [scale, setScale] = useState(0)
  const [painted, setPainted] = useState(false)
  const live = status === 'live'

  useEffect(() => {
    const el = box.current
    if (!live || !el) {
      setPainted(false)
      return
    }
    const watch = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / WIDTH))
    watch.observe(el)
    return () => watch.disconnect()
  }, [live])

  return (
    <div ref={box} className="org-frame relative aspect-[16/10] w-full overflow-hidden [contain:paint]">
      <Art initial={name.trim().charAt(0).toUpperCase()} loading={live} note={live ? null : status === 'draft' ? t('showcase.preview.draft') : t('showcase.preview.offline')} />
      {live && near && scale > 0 && (
        <iframe
          src={url}
          title={t('showcase.preview.title', { name })}
          aria-hidden
          tabIndex={-1}
          scrolling="no"
          loading="lazy"
          sandbox="allow-scripts allow-same-origin"
          onLoad={() => setPainted(true)}
          className={`pointer-events-none absolute start-0 top-0 origin-top-left rtl:origin-top-right border-0 bg-white transition-opacity duration-700 ${painted ? 'opacity-100' : 'opacity-0'}`}
          style={{ width: WIDTH, height: HEIGHT, transform: `scale(${scale})` }}
        />
      )}
    </div>
  )
}

/** Tips toward the mouse and lifts a little; still for touch and reduced motion. */
export function Tilt({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const rotateX = useSpring(x, { stiffness: 160, damping: 20 })
  const rotateY = useSpring(y, { stiffness: 160, damping: 20 })

  function move(e: PointerEvent<HTMLDivElement>) {
    if (reduce || e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    x.set(-((e.clientY - r.top) / r.height - 0.5) * 7)
    y.set(((e.clientX - r.left) / r.width - 0.5) * 7)
  }
  function leave() {
    x.set(0)
    y.set(0)
  }

  return (
    <div className="[perspective:1100px]">
      <motion.div onPointerMove={move} onPointerLeave={leave} style={{ rotateX, rotateY }} whileHover={reduce ? undefined : { y: -5 }} transition={{ duration: 0.35, ease: [0.2, 0.7, 0.2, 1] }}>
        {children}
      </motion.div>
    </div>
  )
}
