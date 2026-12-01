'use client'

import { useState } from 'react'

const PALETTE = [
  'bg-emerald-600', 'bg-teal-600', 'bg-sky-600', 'bg-indigo-500', 'bg-violet-500', 'bg-fuchsia-600', 'bg-rose-500', 'bg-orange-500', 'bg-amber-600', 'bg-lime-600',
]

/** A stable colour from the phone (or any key), so a contact keeps its colour everywhere. */
export function avatarColor(key: string | null | undefined): string {
  let h = 0
  for (const ch of key ?? '') h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return PALETTE[h % PALETTE.length]
}

export function initialsOf(name: string | null | undefined): string {
  const parts = (name ?? '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '#'
  return ((parts[0][0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] ?? '' : '')).toUpperCase()
}

const SIZES = { xs: 'h-6 w-6 text-[10px]', sm: 'h-8 w-8 text-xs', md: 'h-11 w-11 text-sm', lg: 'h-20 w-20 text-2xl' }

/** Round avatar: the picture when there is one (falls back on error), else initials on a colour from the phone. */
export default function WaAvatar({ name, colorKey, src, size = 'md', className = '' }: { name: string | null | undefined; colorKey?: string | null; src?: string | null; size?: keyof typeof SIZES; className?: string }) {
  const [broken, setBroken] = useState(false)
  const base = `${SIZES[size]} shrink-0 rounded-full ${className}`
  if (src && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={`${base} object-cover bg-surface-secondary`} onError={() => setBroken(true)} />
  }
  return (
    <span aria-hidden className={`${base} ${avatarColor(colorKey ?? name)} inline-flex select-none items-center justify-center font-semibold text-white`}>
      {initialsOf(name)}
    </span>
  )
}
