'use client'

import { Children, createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { animate, motion, MotionConfig, useInView, useReducedMotion, type Variants } from 'motion/react'
import { formatNumber } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'

// The ecom host's motion kit: everything rises softly into view once, numbers count to their value, and nothing moves
// under prefers-reduced-motion or inside CalmMotion. CSS-only effects (zari thread, float, marquee, shimmer, live dot, lift,
// sheen) are in ecom.css.

const EASE = [0.2, 0.7, 0.2, 1] as const
const STILL = 'motion-reduce:!opacity-100 motion-reduce:!transform-none'

const Calm = createContext(false)

/** Where owners work (the dashboard): everything inside draws at once, nothing rises or counts. */
export function CalmMotion({ children }: { children: ReactNode }) {
  return (
    <Calm.Provider value>
      <MotionConfig reducedMotion="always">{children}</MotionConfig>
    </Calm.Provider>
  )
}

type RevealProps = { children: ReactNode; className?: string; delay?: number; y?: number; as?: 'div' | 'section' | 'li' | 'span'; style?: CSSProperties }

/** Fades and rises into view the first time it scrolls in. Server and client render the same tree; under reduced motion
 *  it appears at once (a CSS override also keeps it visible if the observer never fires). */
export function Reveal({ children, className, delay = 0, y = 18, as = 'div', style }: RevealProps) {
  const reduce = useReducedMotion()
  const calm = useContext(Calm)
  if (calm) {
    const Plain = as
    return <Plain className={className} style={style}>{children}</Plain>
  }
  const Tag = motion[as] as typeof motion.div
  return (
    <Tag
      className={`${STILL} ${className ?? ''}`}
      style={style}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={reduce ? { duration: 0 } : { duration: 0.6, delay, ease: EASE }}
    >
      {children}
    </Tag>
  )
}

const list: Variants = { hidden: {}, shown: { transition: { staggerChildren: 0.07 } } }
const listStill: Variants = { hidden: {}, shown: {} }
const item: Variants = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } } }
const itemStill: Variants = { hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0, transition: { duration: 0 } } }

/** A grid or list whose children arrive one after another. Wrap each child in StaggerItem. */
export function Stagger({ children, className, as = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'ul' | 'ol' }) {
  const reduce = useReducedMotion()
  const calm = useContext(Calm)
  if (calm) {
    const Plain = as
    return <Plain className={className}>{children}</Plain>
  }
  const Tag = motion[as] as typeof motion.div
  return (
    <Tag className={className} variants={reduce ? listStill : list} initial="hidden" whileInView="shown" viewport={{ once: true, amount: 0.15 }}>
      {children}
    </Tag>
  )
}

/** `listCard`: a row of a list inside a card, which drops its frame on phones (`data-list-card`). */
export function StaggerItem({ children, className, as = 'div', listCard }: { children: ReactNode; className?: string; as?: 'div' | 'li'; listCard?: boolean }) {
  const reduce = useReducedMotion()
  const calm = useContext(Calm)
  if (calm) {
    const Plain = as
    return <Plain data-list-card={listCard ? '' : undefined} className={className}>{children}</Plain>
  }
  const Tag = motion[as] as typeof motion.div
  return <Tag data-list-card={listCard ? '' : undefined} className={`${STILL} ${className ?? ''}`} variants={reduce ? itemStill : item}>{children}</Tag>
}

// 'inr': rupees (Jeffi's prices, and the Indian sample stores in the app demos).
type Format = 'inr' | 'number' | 'percent'
const fmt = (n: number, format: Format, decimals: number) => {
  if (format === 'inr') return formatPlatformMoney(n, { fractionDigits: decimals })
  const v = formatNumber(n, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
  return format === 'percent' ? `${v}%` : v
}

/** A number that counts up when it comes into view and glides to a new value when it changes (a price on a toggle).
 *  The server renders the final value, so it reads right without script; once hydrated it starts from 0. */
export function CountUp({ value, format = 'number', decimals = 0, duration = 1.1, className }: { value: number; format?: Format; decimals?: number; duration?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, amount: 0.6 })
  const calm = useContext(Calm)
  const reduce = useReducedMotion() || calm
  const from = useRef(0)
  const [shown, setShown] = useState(value)

  useEffect(() => {
    if (reduce) {
      setShown(value)
      from.current = value
      return
    }
    // Out of view it waits at its start, so the count runs when it scrolls in.
    if (!inView) {
      setShown(from.current)
      return
    }
    const controls = animate(from.current, value, { duration, ease: EASE, onUpdate: v => setShown(v) })
    from.current = value
    return () => controls.stop()
  }, [value, inView, reduce, duration])

  return <span ref={ref} className={`tabular-nums ${className ?? ''}`}>{fmt(shown, format, decimals)}</span>
}

/** Content that scrolls sideways forever; it is rendered twice so the loop has no seam. */
export function Marquee({ children, className, seconds = 40 }: { children: ReactNode; className?: string; seconds?: number }) {
  const items = Children.toArray(children)
  return (
    <div className={`overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)] ${className ?? ''}`}>
      <div className="ecom-marquee" style={{ '--marquee-duration': `${seconds}s` } as CSSProperties}>
        <div className="flex shrink-0 items-center">{items}</div>
        <div className="flex shrink-0 items-center" aria-hidden>{items}</div>
      </div>
    </div>
  )
}

/** A gold hairline that shimmers: the host's section divider. */
export function Zari({ className }: { className?: string }) {
  return <div aria-hidden className={`ecom-zari ${className ?? ''}`} />
}
