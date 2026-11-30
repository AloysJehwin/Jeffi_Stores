'use client'

import { cloneElement, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { ADMIN_NAV } from '@/lib/admin/nav'
import { NavIcon } from '@/components/admin/AdminSidebarNav'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { ap } from '@/lib/shared/admin-path'

/** The page-header icon: a bare accent glyph on a soft tile. Pass an h-5 w-5 icon. */
export function PageIcon({ children }: { children: ReactNode }) {
  return <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface-secondary text-accent-500">{children}</span>
}

// Pages the sidebar does not list directly.
const EXTRA: { href: string; label: string; matchPaths?: string[] }[] = [
  { href: '/admin/wallet', label: 'Wallet' },
  { href: '/admin/settings/homepage', label: 'Homepage' },
]
const LINKS = [...ADMIN_NAV, ...EXTRA]

/** The sidebar icon of the admin page being viewed (longest matching route); nothing off the admin routes. */
export function CurrentPageIcon() {
  const pathname = usePathname()
  const host = useAdminHost()
  if (!pathname) return null
  let best: { href: string; label: string } | null = null
  let bestLen = -1
  for (const l of LINKS) {
    const hrefs = [l.href, ...(l.matchPaths ?? [])]
    for (const h of hrefs) {
      const p = ap(h, host)
      if ((pathname === p || (p !== '/' && pathname.startsWith(p + '/'))) && p.length > bestLen) {
        best = l
        bestLen = p.length
      }
    }
  }
  if (!best) return null
  const icon = NavIcon({ label: best.label })
  return <PageIcon>{cloneElement(icon, { className: 'h-5 w-5' })}</PageIcon>
}
