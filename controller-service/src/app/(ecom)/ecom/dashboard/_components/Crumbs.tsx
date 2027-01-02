'use client'

import { createContext, useContext } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'

/** The console path, set by ConsoleShell. Pages outside the console (onboarding) have none, so no way back is shown. */
export const ConsolePath = createContext<string | null>(null)

export interface Crumb {
  label: string
  href?: string
}

/** The way back over a page title: Overview (inside the console), any `crumbs`, then the page's menu group. Drawn only
 *  when it leads somewhere: a lone label over a title would only name the page again. */
export default function Crumbs({ eyebrow, crumbs = [] }: { eyebrow?: string; crumbs?: Crumb[] }) {
  const t = useTranslations('controller.ecom')
  const path = useContext(ConsolePath)
  const home: Crumb[] = path && path !== '/dashboard' && path.startsWith('/dashboard') ? [{ label: t('console.nav.overview'), href: '/dashboard' }] : []
  const trail: Crumb[] = [...home, ...crumbs, ...(eyebrow ? [{ label: eyebrow }] : [])]
  if (!trail.some(c => c.href)) return null
  return (
    <nav aria-label={t('console.breadcrumb')} className="mb-1 break-words text-sm text-foreground-muted">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {trail.map((c, i) => (
          <li key={`${c.label}-${i}`} className="flex min-w-0 max-w-full items-center gap-2">
            {i > 0 && <span aria-hidden className="shrink-0 text-foreground-muted">/</span>}
            {c.href ? (
              <Link href={c.href} title={c.label} className="ecom-focus min-w-0 truncate max-md:-my-3.5 max-md:py-3.5 rounded underline-offset-4 transition-colors hover:text-foreground hover:underline">
                {c.label}
              </Link>
            ) : (
              <span className="min-w-0 truncate" title={c.label}>{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}
