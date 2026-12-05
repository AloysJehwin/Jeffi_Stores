'use client'

import { useEffect, useState } from 'react'
import { useKitWord } from './kit/dialog'

const URLS = { whatsapp: '/api/admin/whatsapp/chats?filter=unread&limit=1' } as const
const pick = { whatsapp: (d: any) => Number(d?.counts?.unread) || 0 }

/** Small unread count beside a sidebar link (polled every 60 s and on window focus). Hidden at 0 and when the admin may not read it. */
export default function NavBadge({ kind, dot = false, className = '' }: { kind: keyof typeof URLS; dot?: boolean; className?: string }) {
  const [count, setCount] = useState(0)
  // i18n-keys: admin.kit.nav.*
  const word = useKitWord()
  useEffect(() => {
    let dead = false
    const load = async () => {
      try {
        const r = await fetch(URLS[kind], { cache: 'no-store' })
        if (!r.ok) return !dead && setCount(0)
        const n = pick[kind](await r.json().catch(() => null))
        if (!dead) setCount(n)
      } catch {
        /* keep the last count */
      }
    }
    void load()
    const t = setInterval(load, 60_000)
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    return () => {
      dead = true
      clearInterval(t)
      window.removeEventListener('focus', onFocus)
    }
  }, [kind])
  if (count <= 0) return null
  const unread = word('nav.unread', `${count} unread`, { count })
  if (dot) return <span aria-label={unread} className={`absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-secondary-500 dark:ring-secondary-700 ${className}`} />
  return (
    <span aria-label={unread} className={`inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[11px] font-semibold leading-5 text-white ${className}`}>
      {count > 99 ? '99+' : count}
    </span>
  )
}
