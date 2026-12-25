'use client'

// i18n-keys: admin.tours.ui.*
import { useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronDown, CircleHelp } from 'lucide-react'
import Popover from '@/components/ui/Popover'
import { useHasScopes } from '@/contexts/AdminScopesContext'
import { TOUR_SCOPES, tourForPath } from '@/lib/admin/tours'
import { resetTours, startPageTour } from './tour-client'

const btn = 'relative flex shrink-0 items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-accent-500'

/**
 * Top-bar "Page tour" button: starts this page's tour; the small arrow beside it holds Restart all tours. Hidden on pages
 * without a tour. On phones the arrow alone shows, 44 px with the help icon, and its menu starts the page tour too.
 */
export default function TourHelpButton() {
  const t = useTranslations('admin.tours')
  const pathname = usePathname() || ''
  const scopes = useHasScopes(TOUR_SCOPES)
  const [menu, setMenu] = useState(false)
  const arrow = useRef<HTMLButtonElement | null>(null)
  const tour = tourForPath(pathname)
  if (!tour || (tour.scope && !scopes[tour.scope])) return null

  const restart = async () => {
    setMenu(false)
    if (await resetTours()) startPageTour()
  }

  return (
    <div className="flex shrink-0 items-center">
      <button type="button" onClick={startPageTour} title={t('ui.pageTour')} aria-label={t('ui.pageTour')} className={`${btn} h-9 w-9 min-h-[24px] min-w-[24px] max-md:hidden`}>
        <CircleHelp className="h-5 w-5" aria-hidden />
      </button>
      <button
        ref={arrow}
        type="button"
        onClick={() => setMenu(o => !o)}
        aria-haspopup="menu"
        aria-expanded={menu}
        aria-label={t('ui.tourMenu')}
        title={t('ui.tourMenu')}
        className={`${btn} -ms-1 flex h-9 min-h-[24px] w-6 min-w-[24px] max-md:ms-0 max-md:size-control`}
      >
        <CircleHelp className="h-5 w-5 md:hidden" aria-hidden />
        <ChevronDown className="h-3.5 w-3.5 max-md:hidden" aria-hidden />
      </button>
      <Popover
        open={menu}
        anchor={arrow}
        placement="bottom-end"
        zIndex={10000}
        onDismiss={() => setMenu(false)}
        role="menu"
        style={{ pointerEvents: 'auto' }}
        className="min-w-[12rem] overflow-hidden rounded-lg border border-border-default bg-surface-elevated py-1 shadow-xl"
      >
        <button type="button" role="menuitem" onClick={() => { setMenu(false); startPageTour() }} className="flex min-h-control w-full items-center px-3 text-start text-sm text-foreground hover:bg-surface-secondary focus:bg-surface-secondary focus:outline-none md:hidden">
          {t('ui.pageTour')}
        </button>
        <button type="button" role="menuitem" onClick={restart} className="flex min-h-control w-full items-center px-3 text-start text-sm text-foreground hover:bg-surface-secondary focus:bg-surface-secondary focus:outline-none">
          {t('ui.restartAll')}
        </button>
      </Popover>
    </div>
  )
}
