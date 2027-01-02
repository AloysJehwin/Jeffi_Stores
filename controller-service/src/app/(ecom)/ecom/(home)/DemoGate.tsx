'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { MousePointerClick } from 'lucide-react'
import { useAsk } from './AskProvider'

/** The demo plays by itself for everyone; clicking through it takes a sign-in, or a link of ours that promised it without. */
export default function DemoGate({ children }: { children: ReactNode }) {
  const t = useTranslations('controller.ecom')
  const { demoOpen, ask } = useAsk()
  if (demoOpen) return <>{children}</>
  return (
    <div className="relative">
      <div inert>{children}</div>
      <button type="button" onClick={() => ask({ card: 'demo' })} className="ecom-focus group absolute inset-0 flex items-center justify-center rounded-2xl">
        <span className="ecom-accent-bg inline-flex min-h-control items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold shadow-lg transition-transform group-hover:scale-[1.03] md:px-7 md:py-3 md:text-base">
          <MousePointerClick className="h-4 w-4 shrink-0" aria-hidden />
          {t('site.home.v4.demoGate')}
        </span>
      </button>
    </div>
  )
}
