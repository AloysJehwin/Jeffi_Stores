'use client'

import { useTranslations } from 'next-intl'
import { Loader2 } from 'lucide-react'
import type { SessionView } from './api'
import { pageName } from './PlanStep'

// A build running in the background, read from the progress it saves (lib/site-studio/build.ts: the pages being
// designed and their sections, every few seconds): how far it has got and what it is on now.

export interface LiveBuild {
  built: number
  total: number
  /** The page being designed (the latest one started) and the section it is on. */
  page?: { key: string; label: string; section?: { index: number; total: number; label: string } }
}

export const PROGRESS_FILL = 'linear-gradient(calc(90deg * var(--forward, 1)), var(--org-burgundy), var(--org-gold))'
const CHROME = new Set(['store:header', 'store:footer', 'store:announcement'])

/** The pages being designed now (none once built); older progress names only the latest page. */
export function pagesInProgress(s: Pick<SessionView, 'status' | 'progress' | 'pages'> | null): string[] {
  if (!s || s.status !== 'building') return []
  const p = s.progress
  return (p?.building ?? (p?.page ? [p.page] : [])).filter(k => !s.pages?.[k])
}

export function liveBuild(s: SessionView | null, t: (key: any) => string): LiveBuild | null {
  if (!s || s.status !== 'building') return null
  const planned = (s.plan?.pages ?? []).filter(p => p.enabled)
  const running = pagesInProgress(s)
  const key = s.progress?.page && running.includes(s.progress.page) ? s.progress.page : running[0]
  const page = key ? planned.find(p => p.key === key) : undefined
  return {
    built: planned.filter(p => s.pages?.[p.key]).length,
    total: planned.length,
    ...(page ? { page: { key: page.key, label: pageName(t, page.label), section: s.progress?.sections?.[page.key] } } : {}),
  }
}

/** The newest of the pages just finished that the preview can show (not the header, footer or product card). */
export function newestPage(s: Pick<SessionView, 'plan' | 'progress'> | null | undefined, fresh: string[]): string | undefined {
  const viewable = new Set((s?.plan?.pages ?? []).filter(p => p.enabled && !CHROME.has(p.key)).map(p => p.key))
  const ok = (k: string) => fresh.includes(k) && viewable.has(k)
  return [...(s?.progress?.done ?? [])].reverse().find(ok) ?? fresh.find(ok)
}

/** Following a build from elsewhere: the pages finished since the last look, now marked seen. Only these draw the preview
 *  again; a look that finds none leaves it as it is, while the page list follows the session. */
export function newlyFinished(seen: Set<string>, s: Pick<SessionView, 'pages'> | null | undefined): string[] {
  const fresh = Object.keys(s?.pages ?? {}).filter(k => !seen.has(k))
  fresh.forEach(k => seen.add(k))
  return fresh
}

/** "Designing About · Hero (2 of 6)": the page being designed and the section it is on. */
export function designingText(live: LiveBuild, t: (key: any, values?: any) => string): string | null {
  if (!live.page) return null
  const designing = t('studio.build.designingPage', { page: live.page.label })
  const sec = live.page.section
  return sec ? t('studio.build.progressLine', { message: designing, section: sec.label, index: sec.index + 1, total: sec.total }) : designing
}

/** The build's line: pages done, the page and section being written, and a bar. */
export function LiveBuildLine({ live, className = '' }: { live: LiveBuild; className?: string }) {
  const t = useTranslations('controller.ecom')
  const sec = live.page?.section
  const designing = designingText(live, t)
  const share = (live.built + (sec ? sec.index / Math.max(1, sec.total) : 0)) / Math.max(1, live.total)
  return (
    <div className={`min-w-0 ${className}`}>
      <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground" aria-live="polite">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin org-burgundy-text" aria-hidden />
        <span className="min-w-0">{t('studio.build.buildingTitle', { built: live.built, total: live.total })}</span>
      </p>
      {designing && (
        <p className="mt-0.5 ps-6 text-xs text-foreground-secondary [overflow-wrap:anywhere]">{designing}</p>
      )}
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-secondary" aria-hidden>
        <div className="h-full rounded-full transition-[width] duration-700" style={{ backgroundImage: PROGRESS_FILL, width: `${Math.max(4, Math.min(1, share) * 100)}%` }} />
      </div>
    </div>
  )
}
