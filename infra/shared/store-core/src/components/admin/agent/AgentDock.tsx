'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Bot, ChevronDown, History, Maximize2, Plus, Sparkles } from 'lucide-react'
import AgentChatPanel, { chatTitle } from './AgentChatPanel'
import { signLabel } from '@/components/admin/kit/format'
import { useAdminAgent } from '@/contexts/AdminAgentContext'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { PageContext } from '@/lib/admin-agent/conversations'
import { localizedNavLabel } from '@/lib/admin/nav-i18n'

// The assistant docked at the bottom-right of every admin page (not /admin/agent, which is the full
// view of the same chat). A sheet on phones.

interface Suggestion {
  label: string
  prompt: string
  /** Put the prompt in the box for the admin to finish instead of sending it. */
  fill?: boolean
}

// Ids of the suggestions under agent.suggest.
const GENERAL = ['yesterdayOrders', 'restockPlan', 'stuckShipments', 'topCustomers']

const FOR_ENTITY: Record<string, string[]> = {
  order: ['summariseOrder', 'whereIsIt', 'statusHistory', 'markShipped', 'cancelOrder', 'draftRefund', 'createTaskHere'],
  product: ['stockAndSales', 'changePrice', 'adjustStock', 'recentEdits', 'similarProducts', 'createTaskHere'],
  customer: ['summariseCustomer', 'recentPurchases', 'addNote', 'createTaskHere'],
  task: ['summariseTask', 'moveTask', 'commentTask'],
}

// A list the admin has filtered: the rows they see.
const FOR_LIST = ['whatAmILookingAt', 'howMany', 'changeThese']

const FOR_SECTION: Record<string, string[]> = {
  Orders: ['ordersNeedingAttention'],
  Products: ['slowMovers'],
  Customers: ['newThisWeek'],
}

// These put the prompt in the box.
const FILL = new Set(['markShipped', 'cancelOrder', 'changePrice', 'adjustStock', 'addNote', 'changeThese', 'createTaskHere', 'commentTask'])

const NOT_FILTERS = new Set(['tab', 'page', 'sort', 'dir', 'view', 'edit', 'c'])

/** Counts the page's filters. Rendered only in the open dock, which never renders on the server, so
 *  reading the URL here can't make the server and client HTML differ. */
function FilterCount({ onChange }: { onChange: (n: number) => void }) {
  const params = useSearchParams()
  useEffect(() => onChange([...new Set(params.keys())].filter(k => !NOT_FILTERS.has(k)).length), [params, onChange])
  return null
}

type Translate = { (key: string, values?: Record<string, string>): string; has(key: string): boolean }

// The entity kind in the admin's language; one with no key keeps its id.
function kindName(t: Translate, kind: string): string {
  const key = `agent.kinds.${kind}`
  return t.has(key) ? t(key) : kind // i18n-keys: admin.core.agent.kinds.*
}

// A row's inner id; a task's key or a campaign's kind can be read as it is.
const ROW_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function suggestionsFor(pc: PageContext | null, filters: number, t: Translate, currency?: string): Suggestion[] {
  // i18n-keys: admin.core.agent.suggest.*
  const make = (id: string): Suggestion => ({ label: t(`agent.suggest.${id}.label`), prompt: signLabel(t(`agent.suggest.${id}.prompt`), currency), fill: FILL.has(id) })
  const kind = pc?.entity?.kind
  if (kind) {
    if (FOR_ENTITY[kind]) return FOR_ENTITY[kind].map(make)
    const summarise = t('agent.summariseThis', { kind: kindName(t, kind) })
    return [{ label: summarise, prompt: summarise }]
  }
  const section = FOR_SECTION[pc?.section ?? ''] ?? []
  return (filters ? [...FOR_LIST, ...section] : [...section, ...GENERAL]).slice(0, 5).map(make)
}

export default function AgentDock() {
  const { chat, enabled, showButton, open, onAgentPage, inlineChat, pageContext, openAgent, closeAgent, toggleAgent, expandToFull } = useAdminAgent()
  const [showHistory, setShowHistory] = useState(false)
  const [filters, setFilters] = useState(0)
  const currency = useStoreConfig().region?.currency
  const t = useTranslations('admin.core')
  const locale = useLocale()
  const dialogRef = useRef<HTMLDivElement>(null)
  const buttonShown = enabled && showButton && !open && !onAgentPage && !inlineChat

  // Toasts sit above the floating button while it shows. Phones have no floating button (top bar only).
  useEffect(() => {
    const mq = window.matchMedia?.('(min-width: 768px)')
    const apply = () => document.documentElement.style.setProperty('--dock-offset', buttonShown && (mq?.matches ?? true) ? '64px' : '0px')
    apply()
    mq?.addEventListener?.('change', apply)
    return () => {
      mq?.removeEventListener?.('change', apply)
      document.documentElement.style.removeProperty('--dock-offset')
    }
  }, [buttonShown])

  useEffect(() => {
    if (!open) return
    const onEsc = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]') && closeAgent()
    document.addEventListener('keydown', onEsc)
    return () => document.removeEventListener('keydown', onEsc)
  }, [open, closeAgent])

  if (!enabled || onAgentPage || inlineChat) return null

  const { info } = chat
  const title = chat.conversationId || chat.turns.length ? chatTitle(info.title, t) : t('agent.newChat')
  // The section comes from the URL; English shows it as it is.
  const section = pageContext?.section
  const sectionName = !section ? t('agent.adminSection') : locale === 'en' ? section : localizedNavLabel(t, section)
  const entity = pageContext?.entity
  const where = info.readOnly
    ? t('agent.sharedBy', { name: info.ownerName || t('agent.anotherAdmin') })
    : entity
      ? ROW_ID.test(entity.id)
        ? t('agent.onThis', { kind: kindName(t, entity.kind) })
        : t('agent.onEntity', { kind: kindName(t, entity.kind), id: entity.id })
      : `${t('agent.onSection', { section: sectionName })}${filters ? ` · ${t('agent.filters', { count: filters })}` : ''}`
  const btn = 'p-1.5 max-sm:p-3 rounded-lg text-foreground-muted hover:text-foreground hover:bg-surface-secondary transition-colors'

  return (
    <>
      {buttonShown && (
        <button
          type="button"
          onClick={toggleAgent}
          className="fixed z-40 end-4 bottom-[max(1rem,env(safe-area-inset-bottom))] w-12 h-12 rounded-full shadow-lg bg-gradient-to-br from-accent-500 to-secondary-500 text-white hidden md:flex items-center justify-center hover:scale-105 transition-transform focus:outline-none focus:ring-2 focus:ring-accent-500 focus:ring-offset-2"
          title={t('agent.assistant')}
          aria-label={t('agent.open')}
        >
          <Bot className="w-5 h-5" />
          {chat.loading && <span className="absolute top-0.5 end-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />}
        </button>
      )}

      {open && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-label={t('agent.assistant')}
          className="fixed z-50 inset-0 sm:inset-auto sm:end-4 sm:bottom-4 sm:w-[420px] sm:h-[min(640px,calc(100dvh-5rem))] flex flex-col bg-surface-elevated sm:rounded-2xl border border-border-default shadow-2xl overflow-hidden pt-[env(safe-area-inset-top)] sm:pt-0"
        >
          <Suspense fallback={null}>
            <FilterCount onChange={setFilters} />
          </Suspense>
          <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border-default shrink-0">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-accent-500 to-secondary-500 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 title={title} className="text-sm font-semibold text-foreground truncate">{title}</h2>
              <p title={where} className="text-[10px] text-foreground-muted truncate">{where}</p>
            </div>
            <button
              onClick={() => setShowHistory(s => !s)}
              className={showHistory ? 'p-1.5 max-sm:p-3 rounded-lg bg-surface-secondary text-foreground' : btn}
              title={t('agent.yourChats')}
              aria-label={t('agent.yourChats')}
              aria-pressed={showHistory}
            >
              <History className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                chat.reset()
                setShowHistory(false)
              }}
              className={btn}
              title={t('agent.newChat')}
              aria-label={t('agent.newChat')}
            >
              <Plus className="w-4 h-4" />
            </button>
            <button onClick={expandToFull} className={btn} title={t('agent.fullView')} aria-label={t('agent.fullView')}>
              <Maximize2 className="w-4 h-4" />
            </button>
            <button onClick={closeAgent} className={btn} title={t('agent.minimise')} aria-label={t('agent.minimise')}>
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>

          <AgentChatPanel
            chat={chat}
            variant="dock"
            showHistory={showHistory}
            onConversationPicked={() => setShowHistory(false)}
            approveWrapper={node => <RequireWrite scope="agent:write">{node}</RequireWrite>}
            empty={
              <div className="py-6">
                <div className="flex items-center gap-2 mb-1">
                  <Sparkles className="w-4 h-4 text-accent-500" />
                  <p className="text-sm font-medium text-foreground">{t('agent.howCanIHelp')}</p>
                </div>
                <p className="text-xs text-foreground-muted mb-4">
                  {t('agent.intro')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {suggestionsFor(pageContext, filters, t, currency).map(s => (
                    <button
                      key={s.label}
                      onClick={() => {
                        if (!s.fill) return openAgent({ prompt: s.prompt })
                        chat.setInput(s.prompt)
                        requestAnimationFrame(() => dialogRef.current?.querySelector('textarea')?.focus())
                      }}
                      className="px-2.5 py-1.5 max-md:min-h-control rounded-full border border-border-default text-xs text-foreground hover:border-accent-500 hover:bg-surface-secondary transition-colors"
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            }
          />
        </div>
      )}
    </>
  )
}
