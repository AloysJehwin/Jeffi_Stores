'use client'

import { useEffect, useId, useState, useRef } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { navFor, type NavGroup, type NavItem } from './nav'
import TenantSwitcher from './TenantSwitcher'
import ConsoleFrame, { ConsoleBrand, ConsoleOwner } from './_components/ConsoleFrame'
import { ConsolePath } from './_components/Crumbs'
import AnchorProvider from '@/components/admin/anchors/AnchorProvider'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'
import { CalmMotion } from '../_ui/motion'

interface TenantLite {
  slug: string
  display_name: string
  status: string
  service_types: string[]
}

interface Props {
  owner: { email: string; name: string | null }
  tenants: TenantLite[]
  current: TenantLite
  flags?: string[]
  children: React.ReactNode
}

const EASE = [0.2, 0.7, 0.2, 1] as const
const SHUT_KEY = 'ecom.console.collapsed'

/** Which nav groups the owner folded away, remembered in this browser. */
function useFolded(activeGroup: string | undefined) {
  const [folded, setFolded] = useState<string[]>([])
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SHUT_KEY) ?? '[]')
      if (Array.isArray(saved)) setFolded(saved)
    } catch {
      /* storage blocked: every group stays open */
    }
  }, [])
  // Going to a page opens the group it is in.
  useEffect(() => {
    if (activeGroup) setFolded(f => (f.includes(activeGroup) ? f.filter(g => g !== activeGroup) : f))
  }, [activeGroup])
  const toggle = (group: string) => {
    const next = folded.includes(group) ? folded.filter(g => g !== group) : [...folded, group]
    setFolded(next)
    try {
      localStorage.setItem(SHUT_KEY, JSON.stringify(next))
    } catch {
      /* not remembered */
    }
  }
  return { folded, toggle }
}

function RailNav({ groups, isActive, folded, onToggle, close, drawer }: {
  groups: NavGroup[]
  isActive: (item: NavItem) => boolean
  folded: string[]
  onToggle: (group: string) => void
  close: () => void
  drawer: boolean
}) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  // The desktop rail and the drawer each slide their own bar.
  const id = useId()
  let n = 0
  // A short window cuts the list: the entry you are at comes into view.
  const nav = useRef<HTMLElement>(null)
  const current = groups.flatMap(g => g.items).find(isActive)?.href
  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' })
  }, [current])

  return (
    <motion.nav ref={nav} layoutScroll className="-mx-1 min-h-[10rem] flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-1 py-1">
      {groups.map((g, gi) => {
        const shut = !!g.title && folded.includes(g.title)
        const listId = `${id}-${gi}`
        return (
          <div key={g.title ?? gi}>
            {g.title && (
              <button
                type="button"
                aria-expanded={!shut}
                aria-controls={listId}
                onClick={() => onToggle(g.title!)}
                className="org-square ecom-focus mb-0.5 flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1 max-md:min-h-control max-lg:min-h-11 text-[11px] font-semibold text-foreground-muted transition-colors hover:text-foreground"
              >
                <span className="min-w-0 break-words text-start">{t(g.title)}</span>
                <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform duration-300 motion-reduce:transition-none ${shut ? '-rotate-90' : ''}`} aria-hidden />
              </button>
            )}
            <motion.div
              id={listId}
              initial={false}
              animate={shut
                ? { height: 0, opacity: 0, overflow: 'hidden', transitionEnd: { visibility: 'hidden' } }
                : { height: 'auto', opacity: 1, visibility: 'visible', transitionEnd: { overflow: 'visible' } }}
              transition={{ duration: reduce ? 0 : 0.35, ease: EASE }}
            >
              <ul className="space-y-0.5">
                {g.items.map(item => {
                  const active = isActive(item)
                  const Icon = item.icon
                  const delay = n++ * 0.035
                  return (
                    <motion.li
                      key={item.href}
                      initial={drawer && !reduce ? { opacity: 0, x: -14 } : false}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.4, delay, ease: EASE }}
                    >
                      <Link
                        href={item.href}
                        onClick={close}
                        aria-current={active ? 'page' : undefined}
                        className={`ecom-focus group relative flex scroll-my-9 items-center gap-3 px-3 py-2 max-md:min-h-control max-lg:min-h-11 rounded-xl text-sm transition-colors ${
                          active ? 'text-foreground font-semibold' : 'text-foreground-secondary ecom-hover hover:text-foreground'
                        }`}
                      >
                        {active && (
                          <motion.span
                            aria-hidden
                            layoutId={`${id}-current`}
                            className="absolute inset-0 z-0 bg-[var(--cur-bg)]"
                            style={{ borderRadius: 12 }}
                            transition={{ duration: reduce ? 0 : 0.45, ease: EASE }}
                          >
                            <span className="org-burgundy-bg absolute inset-y-2 start-0 w-[3px] rounded-full" />
                          </motion.span>
                        )}
                        <Icon className={`relative z-10 w-4 h-4 flex-shrink-0 transition-transform duration-200 motion-reduce:transform-none ${active ? 'org-burgundy-text' : 'group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5'}`} />
                        <span className="relative z-10 min-w-0 break-words">{t(item.label)}</span>
                      </Link>
                    </motion.li>
                  )
                })}
              </ul>
            </motion.div>
          </div>
        )
      })}
    </motion.nav>
  )
}

export default function ConsoleShell({ owner, tenants, current, flags = [], children }: Props) {
  const t = useTranslations('controller.ecom')
  const pathname = usePathname()
  const router = useRouter()
  const [switching, setSwitching] = useState(false)
  const storeUrl = `https://${current.slug}.jeffistores.in`
  const india = useIndiaStore()
  const groups = navFor(current.service_types, flags, india)
  const hasStore = current.service_types.includes('store')
  const isActive = (item: NavItem) => (item.exact ? pathname === item.href : pathname.startsWith(item.href))
  const { folded, toggle } = useFolded(groups.find(g => g.items.some(isActive))?.title)

  async function switchTenant(slug: string) {
    if (slug === current.slug) return
    setSwitching(true)
    await fetch('/api/ecom/tenant/select', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug }),
    }).catch(() => {})
    setSwitching(false)
    router.refresh()
  }

  const rail = (close: () => void, drawer = false) => (
    <motion.div layoutRoot className="flex flex-col h-full">
      <ConsoleBrand />

      <TenantSwitcher items={tenants} value={current.slug} disabled={switching} onChange={switchTenant} />

      <RailNav groups={groups} isActive={isActive} folded={folded} onToggle={toggle} close={close} drawer={drawer} />

      <div className="mt-6 pt-4 border-t border-border-default space-y-2">
        {hasStore && current.status === 'active' && (
          <a
            href={storeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ecom-sheen flex items-center justify-center gap-2 w-full px-3 py-2 max-md:min-h-control max-lg:min-h-11 rounded-full ecom-accent-bg text-white text-sm font-semibold"
          >
            <span className="min-w-0 truncate" title={t('console.openStore')}>{t('console.openStore')}</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden />
          </a>
        )}
        <ConsoleOwner owner={owner} />
      </div>
    </motion.div>
  )

  return (
    <ConsolePath.Provider value={pathname}>
      <AnchorProvider endpoint={`/api/ecom/search/anchors?tenant=${encodeURIComponent(current.slug)}`}>
        <ConsoleFrame rail={rail} title={current.display_name} calm>
          <CalmMotion>{children}</CalmMotion>
        </ConsoleFrame>
      </AnchorProvider>
    </ConsolePath.Provider>
  )
}
