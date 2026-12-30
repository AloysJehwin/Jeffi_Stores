'use client'

import { cloneElement, createContext, useContext, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { ADMIN_NAV } from '@/lib/admin/nav'
import { NavIcon } from '@/components/admin/AdminSidebarNav'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { ap } from '@/lib/shared/admin-path'

/** The page-header icon: a bare accent glyph on a soft tile. Pass an h-5 w-5 icon; on phones the header makes the tile
 * 28px and the glyph 24px (header-layout.ts). */
export function PageIcon({ children }: { children: ReactNode }) {
  return <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface-secondary text-accent-500 max-md:[&>svg]:size-6">{children}</span>
}

type IconLink = { href: string; label: string; matchPaths?: string[]; iconKey?: string }

// Pages the sidebar does not list directly.
const EXTRA: IconLink[] = [
  { href: '/admin/wallet', label: 'Wallet' },
  { href: '/admin/settings/homepage', label: 'Homepage' },
  { href: '/admin/inflation', label: 'Inflation' },
]
const LINKS: IconLink[] = [...ADMIN_NAV, ...EXTRA]

const OwnLinks = createContext<IconLink[] | null>(null)

/** For a console with its own sidebar (the controller): its links, with hrefs as served. */
export function PageIconLinks({ links, children }: { links: IconLink[]; children: ReactNode }) {
  return <OwnLinks.Provider value={links}>{children}</OwnLinks.Provider>
}

/** The sidebar icon of the page being viewed (longest matching route); nothing when no link matches. */
export function CurrentPageIcon() {
  const rawPath = usePathname()
  const host = useAdminHost()
  const own = useContext(OwnLinks)
  if (!rawPath) return null
  // The controller's routes render under /controller before the host rewrite.
  const pathname = own ? rawPath.replace(/^\/controller(?=\/|$)/, '') || '/' : rawPath
  let best: IconLink | null = null
  let bestLen = -1
  for (const l of own ?? LINKS) {
    const hrefs = [l.href, ...(l.matchPaths ?? [])]
    for (const h of hrefs) {
      const p = own ? h : ap(h, host)
      if ((pathname === p || (p !== '/' && pathname.startsWith(p + '/'))) && p.length > bestLen) {
        best = l
        bestLen = p.length
      }
    }
  }
  if (!best) return null
  const icon = NavIcon({ label: best.iconKey ?? best.label })
  return <PageIcon>{cloneElement(icon, { className: 'h-5 w-5' })}</PageIcon>
}
