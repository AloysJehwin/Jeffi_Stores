import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Menu, Rocket } from 'lucide-react'
import { Sk } from '@/components/admin/kit/skeleton'
import { ConsoleBrand } from '../dashboard/_components/ConsoleFrame'
import { WIZARD_STEPS } from './steps'

/** OnboardShell's frame while the page loads: real step labels when known (`done` of them ticked), else shimmering ones, as for a step with an empty label. */
export default function ShellLoading({ heading, steps, done = 0, groupTitle, children }: { heading?: string; steps?: readonly { label: string }[]; done?: number; groupTitle?: string; children: ReactNode }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className="ecom-console min-h-screen lg:grid lg:grid-cols-[264px_1fr]" aria-busy="true" aria-label={t('onboard.shell.loading')}>
      <aside className="hidden lg:block sticky top-0 h-screen border-e border-border-default bg-surface p-5">
        <div className="flex flex-col h-full">
          <ConsoleBrand />
          <div className="mb-6 flex items-center gap-3 rounded-xl border border-border-default bg-surface-elevated px-3 py-2.5">
            <span className="inline-flex shrink-0 items-center justify-center w-7 h-7 rounded-lg org-peach org-brown">
              <Rocket className="w-3.5 h-3.5" />
            </span>
            <span className="flex-1 min-w-0 space-y-1">
              {heading ? <span className="block truncate text-sm font-semibold text-foreground">{heading}</span> : <Sk className="h-3.5 w-28" />}
              <Sk className="h-2.5 w-32" />
            </span>
          </div>
          <div className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-widest text-foreground-muted">{groupTitle ?? t('onboard.shell.storeSetup')}</div>
          <ol className="space-y-0.5">
            {steps
              ? steps.map((s, i) => (
                  <li key={i} className={`flex min-h-10 items-center gap-3 px-3 py-1.5 rounded-xl text-sm ${i < done ? 'text-foreground-secondary' : 'text-foreground-muted'}`}>
                    {i < done
                      ? <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full org-burgundy-bg"><Check className="h-3.5 w-3.5" strokeWidth={3} /></span>
                      : <span className="h-7 w-7 shrink-0 rounded-full border border-[var(--org-sand-deep)] bg-surface" />}
                    {s.label ? <span className="min-w-0 flex-1 truncate">{s.label}</span> : <Sk className="h-3.5 w-24" />}
                  </li>
                ))
              : Array.from({ length: WIZARD_STEPS.length }).map((_, i) => (
                  <li key={i} className="flex min-h-10 items-center gap-3 px-3 py-1.5">
                    <Sk className="h-7 w-7 shrink-0 rounded-full" />
                    <Sk className={`h-3.5 ${i % 2 ? 'w-16' : 'w-24'}`} />
                  </li>
                ))}
          </ol>
        </div>
      </aside>
      <div className="lg:hidden sticky top-0 z-30 flex items-center justify-between h-14 px-4 border-b border-border-default bg-surface">
        <Menu className="w-5 h-5" />
        <Sk className="h-4 w-32" />
        <span className="w-9" />
      </div>
      <main className="min-w-0 px-5 max-md:px-4 sm:px-8 lg:px-12 py-8 lg:py-10">{children}</main>
    </div>
  )
}
