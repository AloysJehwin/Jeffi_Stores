'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Pause, Play } from 'lucide-react'
import Link from '@/components/i18n/LocaleLink'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

const TONE = {
  dark: 'bg-secondary-800 text-white',
  brand: 'bg-primary-500 text-white',
  accent: 'bg-accent-500 text-white',
} as const

/** Site Builder's announcement bar under the header; several messages take turns. Nothing when none is set. */
export default function AnnouncementBar() {
  const t = useTranslations('storefront.announcement')
  const { chrome } = useStoreConfig()
  const list = chrome?.announcements ?? []
  const [i, setI] = useState(0)
  // Rotation stops on a pause press (WCAG 2.2.2), while hovered or focused, and under reduced motion.
  const [userPaused, setUserPaused] = useState(false)
  const [holding, setHolding] = useState(false)
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const q = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    if (!q) return
    setReduced(q.matches)
    const on = (e: MediaQueryListEvent) => setReduced(e.matches)
    q.addEventListener?.('change', on)
    return () => q.removeEventListener?.('change', on)
  }, [])
  const rotating = list.length > 1 && !userPaused && !holding && !reduced
  useEffect(() => {
    if (!rotating) return
    const timer = setInterval(() => setI(n => (n + 1) % list.length), 5000)
    return () => clearInterval(timer)
  }, [rotating, list.length])
  if (!list.length) return null
  const a = list[i % list.length]
  const body = <span className="truncate">{a.text}</span>
  return (
    <div
      className={`${TONE[a.tone] ?? TONE.dark} text-center text-xs sm:text-sm font-medium`}
      role="region"
      aria-label={t('label')}
      aria-live={rotating ? 'off' : 'polite'}
      onMouseEnter={() => setHolding(true)}
      onMouseLeave={() => setHolding(false)}
      onFocus={e => {
        try {
          if (e.target.matches(':focus-visible')) setHolding(true)
        } catch {
          setHolding(true)
        }
      }}
      onBlur={() => setHolding(false)}
    >
      <div className="container mx-auto px-4 py-2 flex items-center justify-center gap-2 min-h-9">
        {a.href ? (
          <Link href={a.href} className="truncate underline-offset-2 hover:underline">
            {a.text}
          </Link>
        ) : (
          body
        )}
        {list.length > 1 && (
          <button
            type="button"
            onClick={() => setUserPaused(p => !p)}
            aria-label={userPaused ? t('play') : t('pause')}
            className="relative hit-44 ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current opacity-90 hover:opacity-100"
          >
            {userPaused ? <Play className="h-3 w-3" aria-hidden="true" /> : <Pause className="h-3 w-3" aria-hidden="true" />}
          </button>
        )}
      </div>
    </div>
  )
}
