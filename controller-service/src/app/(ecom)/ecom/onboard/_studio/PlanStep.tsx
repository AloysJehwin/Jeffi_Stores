'use client'

import { useTranslations } from 'next-intl'
import { ArrowLeft, ArrowRight, Loader2, Paintbrush, Wand2 } from 'lucide-react'
import { ghostBtn, primaryBtn } from '../ui'
import type { BriefReference, PlannedPage, StudioPlan } from '@/lib/site/studio/types'
import { ReferenceStrip } from './StylePreview'

// The page plan: the pages the AI designs section by section (optional ones can be switched off) and the pages that
// take the theme.

// Our own page names (lib/site/studio plan and utility), translated at render; any other label shows as written.
const PAGE_NAME_KEYS: Record<string, string> = {
  'Announcement bar': 'announcementBar',
  Header: 'header',
  Home: 'home',
  'Product listing': 'productListing',
  'Category pages': 'categoryPages',
  'Brand pages': 'brandPages',
  'Search results': 'searchResults',
  'Product page': 'productPage',
  Cart: 'cart',
  Checkout: 'checkout',
  About: 'about',
  Contact: 'contact',
  'All categories': 'allCategories',
  'All brands': 'allBrands',
  Footer: 'footer',
  'Sign in': 'signIn',
  'Sign up': 'signUp',
  'Account pages': 'accountPages',
  'Order details': 'orderDetails',
  Wishlist: 'wishlist',
  Compare: 'compare',
  Policies: 'policies',
  Returns: 'returns',
  'Help and support': 'helpAndSupport',
  'Page not found': 'pageNotFound',
  'Business home': 'businessHome',
  'Trade catalogue': 'tradeCatalogue',
  'Product detail': 'productDetail',
  Quotes: 'quotes',
  Account: 'account',
  Orders: 'orders',
  'Sign in and sign up': 'signInAndUp',
  'Approval pending': 'approvalPending',
  'Your page': 'yourPage',
  'Product card': 'productCard',
}

// i18n-keys: controller.ecom.studio.pageName.*
export function pageName(t: (key: any) => string, label: string): string {
  const key = PAGE_NAME_KEYS[label]
  return key ? t(`studio.pageName.${key}`) : label
}

// The content approaches (lib/site/studio/plan) whose descriptions we translate; their names are shown as written.
// i18n-keys: controller.ecom.studio.approach.*
const APPROACH_IDS = ['storyteller', 'catalogue_first', 'bazaar', 'boutique', 'editorial', 'gallery', 'community', 'launch', 'portfolio', 'trusted', 'personal', 'practical', 'local']

function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`ecom-focus relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] ${on ? 'ecom-accent-bg' : 'bg-[var(--org-sand-deep)]'}`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[18px] rtl:-translate-x-[18px]' : 'translate-x-0.5 rtl:-translate-x-0.5'}`} />
    </button>
  )
}

function PageRow({ p, onToggle, locked, order }: { p: PlannedPage; onToggle: (v: boolean) => void; locked: boolean; order: number }) {
  const t = useTranslations('controller.ecom')
  const name = pageName(t, p.label)
  return (
    <li
      className={`flex items-start gap-3 rounded-xl border border-border-default px-4 py-3 transition-colors motion-safe:animate-fade-in-up ${p.enabled ? 'bg-surface-elevated' : 'org-chrome'}`}
      style={{ animationDelay: `${Math.min(order, 8) * 60}ms`, animationDuration: '450ms', animationFillMode: 'backwards' }}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className={`min-w-0 break-words text-sm font-semibold ${p.enabled ? 'text-foreground' : 'text-foreground-muted line-through'}`}>{name}</span>
          <span className="text-xs text-foreground-muted">
            {t('studio.plan.sections', { count: p.sections.length })}
          </span>
        </div>
        {p.enabled && p.sections.length > 1 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {p.sections.map(s => (
              <span key={s.id} title={s.intent} className="max-w-full truncate rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] text-foreground-secondary">
                {s.label}
              </span>
            ))}
          </div>
        )}
      </div>
      {p.optional ? <Toggle on={p.enabled} onChange={onToggle} label={t('studio.plan.include', { page: name })} disabled={locked} /> : <span className="shrink-0 pt-0.5 text-[11px] text-foreground-muted">{t('studio.plan.always')}</span>}
    </li>
  )
}

export default function PlanStep({
  plan,
  locked,
  busy,
  onToggle,
  onBack,
  onNext,
  nextLabel,
  references = [],
  subject = 'store',
}: {
  plan: StudioPlan
  references?: BriefReference[]
  locked: boolean
  busy: boolean
  onToggle: (key: string, on: boolean) => void
  onBack: () => void
  onNext: () => void
  nextLabel: string
  /** What the site is for, in the copy ("store", "business"). */
  subject?: string
}) {
  const t = useTranslations('controller.ecom')
  const groups = (['store', 'business'] as const).map(a => ({ audience: a, pages: plan.pages.filter(p => p.audience === a) })).filter(g => g.pages.length)
  const themed = (['store', 'business'] as const).map(a => ({ audience: a, pages: plan.themed.filter(p => p.audience === a) })).filter(g => g.pages.length)
  return (
    <div>
      <div className="rounded-2xl org-sand px-4 py-3">
        <div className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">{t('studio.plan.approach')}</div>
        <div className="mt-0.5 break-words text-sm">
          <span className="font-semibold text-foreground">{plan.approach.name}.</span> <span className="text-foreground-secondary">{APPROACH_IDS.includes(plan.approach.id) ? t(`studio.approach.${plan.approach.id}`) : plan.approach.description}</span>
        </div>
      </div>
      <ReferenceStrip references={references} />

      <div className={`mt-5 grid grid-cols-1 gap-6 ${themed.length ? 'lg:grid-cols-[3fr_2fr]' : ''}`}>
        <section className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Wand2 className="h-4 w-4 org-brown" /> {t('studio.plan.designedByAi')}
          </h3>
          <p className="mt-0.5 text-xs text-foreground-muted">
            {subject === 'store' ? t('studio.plan.writtenForStore') : subject === 'business' ? t('studio.plan.writtenForBusiness') : t('studio.plan.writtenFor', { subject })}
          </p>
          {groups.map(g => (
            <div key={g.audience} className="mt-3">
              {groups.length > 1 && <div className="mb-1.5 text-xs font-semibold text-foreground-secondary">{g.audience === 'store' ? t('studio.plan.storeGroup') : t('studio.plan.businessGroup')}</div>}
              <ul className="space-y-2">
                {g.pages.map((p, n) => (
                  <PageRow key={p.key} p={p} order={n} locked={locked || busy} onToggle={v => onToggle(p.key, v)} />
                ))}
              </ul>
            </div>
          ))}
        </section>
        {themed.length > 0 && (
          <section className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Paintbrush className="h-4 w-4 org-brown" /> {t('studio.plan.themed')}
            </h3>
            <p className="mt-0.5 text-xs text-foreground-muted">{t('studio.plan.themedNote')}</p>
            {themed.map(g => (
              <div key={g.audience} className="mt-3">
                {themed.length > 1 && <div className="mb-1.5 text-xs font-semibold text-foreground-secondary">{g.audience === 'store' ? t('studio.plan.storeGroup') : t('studio.plan.businessGroup')}</div>}
                <div className="flex flex-wrap gap-1.5">
                  {g.pages.map(p => (
                    <span key={`${p.audience}:${p.key}`} title={pageName(t, p.label)} className="max-w-full truncate rounded-full border border-border-default bg-surface-elevated px-2.5 py-1 text-xs text-foreground-secondary">
                      {pageName(t, p.label)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={onBack} disabled={busy} className={ghostBtn}>
          <ArrowLeft className="h-4 w-4" /> {t('studio.plan.questions')}
        </button>
        <button type="button" onClick={onNext} disabled={busy} className={primaryBtn}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy ? t('studio.plan.findingLooks') : nextLabel}
          {!busy && <ArrowRight className="h-4 w-4" />}
        </button>
      </div>
    </div>
  )
}
