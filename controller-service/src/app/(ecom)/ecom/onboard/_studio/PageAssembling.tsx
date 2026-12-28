import type { ReactNode } from 'react'

// What the preview shows while its first page is being built: a page putting itself together. Blocks arrive one after
// another and shimmer; when the build reports sections done (`progress`, 0–1) that share of them turns solid.

const BLOCKS = 7

function Block({ i, filled, className }: { i: number; filled: number; className: string }) {
  return (
    <span className={`block min-h-0 motion-safe:animate-fade-in-up ${className}`} style={{ animationDelay: `${i * 140}ms`, animationDuration: '500ms', animationFillMode: 'backwards' }}>
      <span className={`block h-full w-full rounded-xl transition-colors duration-500 ${i < filled ? 'org-sand' : 'ecom-shimmer'}`} />
    </span>
  )
}

export default function PageAssembling({ progress = 0, children }: { progress?: number; children: ReactNode }) {
  const filled = Math.round(Math.min(1, Math.max(0, progress)) * BLOCKS)
  return (
    <div className="relative flex h-full w-full items-center justify-center bg-white p-4">
      <div aria-hidden className="absolute inset-0 flex flex-col gap-3 overflow-hidden p-4 sm:p-6">
        <Block i={0} filled={filled} className="h-6 shrink-0" />
        <Block i={1} filled={filled} className="flex-[3]" />
        <div className="grid flex-[2] grid-cols-3 gap-3">
          <Block i={2} filled={filled} className="h-full" />
          <Block i={3} filled={filled} className="h-full" />
          <Block i={4} filled={filled} className="h-full" />
        </div>
        <Block i={5} filled={filled} className="flex-1" />
        <Block i={6} filled={filled} className="h-8 shrink-0" />
      </div>
      <div className="relative inline-flex max-w-full flex-col items-center gap-2 rounded-2xl max-md:rounded-xl border border-[var(--org-gold)] bg-surface-elevated px-5 py-4 text-center text-sm font-medium text-foreground shadow-lg">
        {children}
      </div>
    </div>
  )
}
