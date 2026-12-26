'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import {
  AlertTriangle, ArrowRight, Boxes, ChevronRight, Contact, Eye, FileText, Landmark, Mail, MapPin, Package, PackagePlus, Plus, Receipt, Send, Settings,
  ShoppingCart, Sparkles, Star, Tag, TicketPercent, Undo2, Users, Wallet, type LucideIcon,
} from 'lucide-react'
import Popover from '@/components/ui/Popover'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { ap } from '@/lib/shared/admin-path'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { topAlerts } from '@/lib/admin/home/brief'
import type { HomeAlert, HomeSnapshot } from '@/lib/admin/home/snapshot'
import { CARD, ToneTile } from './HomePrompts'

// The small things around Home's composer: glance pills, the shortcut row and, without the agent, the alert cards.

export interface JumpTile {
  id: string
  path: string
  label: string
}

const JUMP_ICONS: Record<string, LucideIcon> = {
  newProduct: Plus, cashSale: Receipt, quotation: FileText, newPo: PackagePlus, orders: ShoppingCart, packingSlips: Package, returns: Undo2, gst: Landmark,
  labels: Tag, inventory: Boxes, coupons: TicketPercent, campaign: Send, financial: Wallet, customers: Users, crm: Contact, reviews: Star,
  aiAgent: Sparkles, traffic: Eye, rfqs: Mail, delhivery: MapPin, settings: Settings,
}

export const DOT = { red: 'bg-red-500', amber: 'bg-amber-500' }
// phone-controls: keep (also on a span; the link and the button add max-md:hit-44)
export const PILL = 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border-default bg-surface-elevated px-3 py-1 text-xs text-foreground-secondary'

/** "Today ₹X · N orders", the setup progress and the "things need you" list. */
export function GlancePills({ snapshot, tourNeeds }: { snapshot: HomeSnapshot; tourNeeds: boolean }) {
  const formatters = useStoreFormatters()
  const t = useTranslations('admin.core')
  const host = useAdminHost()
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const { today, setup, alerts } = snapshot
  const all = topAlerts(alerts, alerts.length).shown
  return (
    <div className="[@media(max-height:680px)]:hidden md:mt-4">
    <div data-tour="home.today" className="flex items-center gap-2 overflow-x-auto px-3 max-md:px-4 [scrollbar-width:none] max-md:py-2.5 md:flex-wrap md:justify-center md:overflow-visible md:px-0">
      {today && (
        <span className={PILL}>{t('home.glance.today', { amount: formatters.money(today.sales, { fractionDigits: 0 }), count: today.orders })}</span>
      )}
      {setup && (
        <Link href={ap('/admin/setup', host)} className={`${PILL} hover:border-fuchsia-300 dark:hover:border-fuchsia-500/50 max-md:relative max-md:hit-44`}>
          {t('home.glance.setup', { done: setup.done, total: setup.total })}
          <span className="h-1 w-10 overflow-hidden rounded-full bg-surface-secondary" aria-hidden="true">
            <span className="block h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500" style={{ width: `${Math.min(100, Math.round((setup.done / setup.total) * 100))}%` }} />
          </span>
        </Link>
      )}
      {all.length > 0 && (
        <>
          <button
            ref={anchor}
            type="button"
            data-tour={tourNeeds ? 'home.needs' : undefined}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen(o => !o)}
            className={`${PILL} font-medium text-foreground hover:border-fuchsia-300 dark:hover:border-fuchsia-500/50 max-md:relative max-md:hit-44`}
          >
            {t('home.glance.needs', { count: all.length })}
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
          <Popover
            open={open}
            anchor={anchor}
            placement="top"
            fit
            role="dialog"
            aria-label={t('home.glance.needsTitle')}
            onDismiss={() => setOpen(false)}
            className="w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border-default bg-surface-elevated p-1.5 shadow-lg"
          >
            <ul>
              {all.map(a => (
                <li key={a.id}>
                  <Link href={ap(a.path, host)} onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 max-md:min-h-control text-sm text-foreground hover:bg-surface-secondary">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[a.tone]}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">{a.label}</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-foreground-muted" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
            {snapshot.dashboard && (
              <Link href={ap('/admin/dashboard', host)} onClick={() => setOpen(false)} className="mt-1 flex items-center justify-between rounded-xl border-t border-border-default px-2.5 py-2 max-md:min-h-control text-sm font-medium text-foreground hover:bg-surface-secondary">
                {t('home.glance.overview')}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </Popover>
        </>
      )}
    </div>
    </div>
  )
}

/** Round shortcut buttons with a label under each (from md up). */
export function JumpRow({ tiles }: { tiles: JumpTile[] }) {
  const t = useTranslations('admin.core')
  const host = useAdminHost()
  return (
    <div className="hidden md:block">
    <div className="mt-5 [@media(max-height:760px)]:hidden">
    <nav data-tour="home.jump" aria-label={t('home.jump')} className="flex justify-center gap-3">
      {tiles.map(x => {
        const Icon = JUMP_ICONS[x.id] ?? ArrowRight
        return (
          <Link key={x.id} href={ap(x.path, host)} className="group flex w-[4.5rem] flex-col items-center gap-1.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-border-default bg-surface-elevated text-foreground-secondary transition group-hover:border-fuchsia-300 dark:group-hover:border-fuchsia-500/50 group-hover:text-foreground">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="w-full truncate text-center text-[11px] leading-tight text-foreground-secondary">{x.label}</span>
          </Link>
        )
      })}
    </nav>
    </div>
    </div>
  )
}

/** Without the agent: the open alerts as tinted link cards, red first. */
export function AlertGrid({ alerts, limit = 8 }: { alerts: HomeAlert[]; limit?: number }) {
  const host = useAdminHost()
  const { shown } = topAlerts(alerts, limit)
  if (!shown.length) return null
  return (
    <div data-tour="home.needs" className="grid grid-cols-2 gap-2.5 px-3 max-md:px-4 md:px-0">
      {shown.map(a => (
        <Link key={a.id} href={ap(a.path, host)} className={`${CARD} flex items-center gap-3`}>
          <ToneTile tone={a.tone}>
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </ToneTile>
          <span className="min-w-0 text-sm font-medium text-foreground">{a.label}</span>
        </Link>
      ))}
    </div>
  )
}
