'use client'

import { useRef } from 'react'
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react'
import { Medallion, type MedallionTone } from './AppIcon'

// Decorative: app seals on two gold orbits, drifting apart a little as the page scrolls.

type Seal = { icon: string; tone: MedallionTone; at: string; far?: boolean }

const SEALS: Seal[] = [
  { icon: 'ShoppingCart', tone: 'gold', at: 'left-1/2 top-[18%]' },
  { icon: 'Truck', tone: 'sage', at: 'left-[78%] top-[66%]' },
  { icon: 'FileText', tone: 'rose', at: 'left-[22%] top-[66%]' },
  { icon: 'Package', tone: 'burgundy', at: 'left-[18%] top-[18%]', far: true },
  { icon: 'Megaphone', tone: 'rose', at: 'left-[83%] top-[19%]', far: true },
  { icon: 'Boxes', tone: 'gold', at: 'left-[7%] top-[46%]', far: true },
  { icon: 'CreditCard', tone: 'burgundy', at: 'left-[93%] top-[46%]', far: true },
  { icon: 'Users', tone: 'sage', at: 'left-[34%] top-[93%]', far: true },
  { icon: 'Bot', tone: 'gold', at: 'left-[66%] top-[93%]', far: true },
]

export default function HeroArt() {
  const ref = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] })
  const nearY = useTransform(scrollYProgress, [0, 1], [26, -26])
  const farY = useTransform(scrollYProgress, [0, 1], [-16, 16])

  const seals = (far: boolean) => SEALS.filter(s => !!s.far === far).map((s, i) => (
    <span key={s.icon} className={`absolute -translate-x-1/2 -translate-y-1/2 ${s.at}`}>
      <motion.span className="block motion-reduce:!transform-none motion-reduce:!opacity-100" initial={reduce ? false : { opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, delay: 0.15 + (far ? 0.2 : 0) + i * 0.07, ease: [0.2, 0.7, 0.2, 1] }}>
        <span className={`block ${i % 2 ? 'ecom-float' : 'ecom-float-slow'}`}><Medallion name={s.icon} tone={s.tone} /></span>
      </motion.span>
    </span>
  ))

  return (
    <div ref={ref} aria-hidden className="relative mx-auto aspect-square w-full max-w-[26rem]">
      <svg viewBox="0 0 400 400" className="absolute inset-0 h-full w-full" fill="none">
        <circle cx="200" cy="200" r="184" stroke="var(--org-gold)" strokeDasharray="2 9" />
        <circle cx="200" cy="200" r="128" stroke="var(--org-gold)" opacity="0.7" />
        <circle cx="200" cy="200" r="76" fill="var(--org-sand)" />
      </svg>
      <motion.div className="absolute inset-0" style={reduce ? undefined : { y: farY }}>{seals(true)}</motion.div>
      <motion.div className="absolute inset-0" style={reduce ? undefined : { y: nearY }}>{seals(false)}</motion.div>
      <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <Medallion name="LayoutDashboard" size="lg" />
      </span>
    </div>
  )
}
