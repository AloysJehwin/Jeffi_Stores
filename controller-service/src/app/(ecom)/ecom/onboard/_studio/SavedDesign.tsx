'use client'

import { useTranslations } from 'next-intl'
import { ArrowLeft, ArrowRight, LayoutTemplate } from 'lucide-react'
import { ghostBtn, primaryBtn, secondaryBtn } from '../ui'
import { DirectionLook } from './DirectionsStep'
import type { SessionView } from './api'

// The studio's last step before payment: the design is saved, not built. The store's setup builds it once the plan is
// paid (lib/site-studio/setup.ts); a ready-made theme gives a site at once.
export default function SavedDesign({
  session,
  storeName,
  onBack,
  onContinue,
  onThemes,
}: {
  session: SessionView
  storeName: string
  onBack: () => void
  onContinue?: () => void
  /** Opens the ready-made themes; unset when there are none. */
  onThemes?: () => void
}) {
  const t = useTranslations('controller.ecom')
  const look = session.direction!
  const pages = (session.plan?.pages ?? []).filter(p => p.enabled).length
  return (
    <div>
      <link rel="stylesheet" href={look.fontsHref} />
      <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <div className="org-square overflow-hidden rounded-2xl max-md:rounded-xl border-2 border-[var(--org-burgundy)] bg-surface-elevated">
          <DirectionLook d={look} storeName={storeName} />
        </div>
        <div className="min-w-0" role="status">
          <h3 className="font-display text-xl font-black text-foreground">{t('studio.saved.title')}</h3>
          <p className="mt-1 break-words text-sm font-semibold text-foreground">{t('studio.saved.look', { style: look.name, count: pages })}</p>
          <p className="mt-2 max-w-prose text-sm text-foreground-secondary">{t('studio.saved.body')}</p>
          {onThemes && (
            <div className="mt-4">
              <p className="max-w-prose text-sm text-foreground-secondary">{t('studio.saved.sooner')}</p>
              <button type="button" onClick={onThemes} className={`${secondaryBtn} mt-2 max-sm:w-full`}>
                <LayoutTemplate className="h-4 w-4" /> {t('studio.saved.themes')}
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className={ghostBtn}>
          <ArrowLeft className="h-4 w-4" /> {t('studio.phase.direction')}
        </button>
        {onContinue && (
          <button type="button" onClick={onContinue} className={primaryBtn}>
            {t('studio.build.continueRegistration')} <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  )
}
