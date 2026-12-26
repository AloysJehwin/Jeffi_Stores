'use client'

import { useCallback, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ExternalLink, ChevronDown } from 'lucide-react'
import CollapsibleSection from '@/components/admin/CollapsibleSection'
import { PageBody, PageHeader, StatusBadge, api, btnGhost, btnPrimary, useActionToast } from '@/components/admin/kit'
import { useAp } from '@/contexts/AdminHostContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { ResolvedHowTo, ResolvedOwnCredentials, ResolvedStep, SetupGuideResult } from '@/lib/setup-guide/status'
import type { StepStatus } from '@/lib/setup-guide/registry'
import { type Manual, STEP_STATUS, ProgressHeader, Ext, RegisterList, GuideBlock, List, ManualControls, manualText, useManualWords } from '@/components/admin/setup/guide-parts'

export type GuidePayload = SetupGuideResult & { canWrite: boolean }
type Filter = 'all' | 'todo' | 'in_progress' | 'needs_attention' | 'done'
const FILTERS: { id: Filter; key: string }[] = [
  { id: 'all', key: 'all' },
  { id: 'todo', key: 'todo' },
  { id: 'in_progress', key: 'waiting' },
  { id: 'needs_attention', key: 'needsAttention' },
  { id: 'done', key: 'done' },
]

const OPEN: StepStatus[] = ['todo', 'in_progress', 'needs_attention']
function GoLink({ href, external, primary, children }: { href: string; external: boolean; primary?: boolean; children: React.ReactNode }) {
  const ap = useAp()
  const cls = primary ? btnPrimary : btnGhost
  if (external)
    return (
      <a href={href} target="_blank" rel="noreferrer" className={cls}>
        {children} <ExternalLink className="w-3.5 h-3.5" />
      </a>
    )
  return (
    <Link href={ap(href)} className={cls}>
      {children}
    </Link>
  )
}

function OwnCredentialsGuide({ g }: { g: ResolvedOwnCredentials }) {
  const t = useTranslations('admin.core')
  return (
    <div className="space-y-4 rounded-lg border border-border-default bg-surface p-3 sm:p-4">
      <p className="text-sm text-foreground-secondary">{g.summary}</p>
      {g.consoles.length > 0 && (
        <GuideBlock title={t('setup.guide.consoles')}>
          <ul className="space-y-1 text-sm">
            {g.consoles.map(c => (
              <li key={c.url}>
                <Ext href={c.url}>{c.label}</Ext>
              </li>
            ))}
          </ul>
        </GuideBlock>
      )}
      {g.create.length > 0 && (
        <GuideBlock title={t('setup.guide.create')}>
          <List items={g.create} />
        </GuideBlock>
      )}
      <GuideBlock title={t('setup.guide.steps')}>
        <List items={g.steps} ordered />
      </GuideBlock>
      <RegisterList items={g.register} />
      {g.permissions.length > 0 && (
        <GuideBlock title={t('setup.guide.permissions')}>
          <ul className="space-y-1 text-sm">
            {g.permissions.map(p => (
              <li key={p.name} className="text-foreground-secondary">
                <code dir="ltr" className="break-all text-xs text-foreground">{p.name}</code>: {p.why}
              </li>
            ))}
          </ul>
        </GuideBlock>
      )}
      {g.approval.length > 0 && (
        <GuideBlock title={t('setup.guide.approvals')}>
          <ul className="space-y-1 text-sm text-foreground-secondary">
            {g.approval.map(a => (
              <li key={a.step}>
                {a.step}
                {a.wait && <span className="text-foreground-muted"> · {a.wait}</span>}
              </li>
            ))}
          </ul>
        </GuideBlock>
      )}
      <GuideBlock title={t('setup.guide.pasteBack')}>
        <p className="text-sm text-foreground-secondary">{g.paste.fields.join(', ')}</p>
        <div>
          <GoLink href={g.paste.href} external={g.paste.external}>
            {g.paste.label}
          </GoLink>
        </div>
      </GuideBlock>
      {g.rejections.length > 0 && (
        <GuideBlock title={t('setup.guide.rejections')}>
          <List items={g.rejections} />
        </GuideBlock>
      )}
      {g.notes.length > 0 && (
        <GuideBlock title={t('setup.guide.notes')}>
          <List items={g.notes} />
        </GuideBlock>
      )}
    </div>
  )
}

function HowToGuide({ h }: { h: ResolvedHowTo }) {
  const t = useTranslations('admin.core')
  return (
    <div className="space-y-4 rounded-lg border border-border-default bg-surface p-3 sm:p-4">
      {h.before.length > 0 && (
        <GuideBlock title={t('setup.guide.haveReady')}>
          <List items={h.before} />
        </GuideBlock>
      )}
      <GuideBlock title={t('setup.guide.steps')}>
        <List items={h.steps} ordered />
      </GuideBlock>
      {h.wait && (
        <GuideBlock title={t('setup.guide.wait')}>
          <p className="text-sm text-foreground-secondary">{h.wait}</p>
        </GuideBlock>
      )}
      {h.links.length > 0 && (
        <GuideBlock title={t('setup.guide.links')}>
          <ul className="space-y-1 text-sm">
            {h.links.map(l => (
              <li key={l.url}>
                <Ext href={l.url}>{l.label}</Ext>
              </li>
            ))}
          </ul>
        </GuideBlock>
      )}
      {h.notes.length > 0 && (
        <GuideBlock title={t('setup.guide.notes')}>
          <List items={h.notes} />
        </GuideBlock>
      )}
    </div>
  )
}

function GuideToggle({ open, onClick, children }: { open: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className={btnGhost} aria-expanded={open} onClick={onClick}>
      {children}
      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  )
}

/** Catalog key for a registry step: 'a-b' -> 'aB'. */
const stepKey = (id: string) => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())

function StepRow({ step, canWrite, busy, onSave }: { step: ResolvedStep; canWrite: boolean; busy: boolean; onSave: (id: string, m: Manual) => void }) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const manualWords = useManualWords()
  // i18n-keys: admin.core.setup.steps.*
  const at = `setup.steps.${stepKey(step.textId ?? step.id)}`
  const title = t.has(`${at}.title`) ? t(`${at}.title`) : step.title
  const why = t.has(`${at}.why`) ? t(`${at}.why`) : step.why
  const [guide, setGuide] = useState<'how' | 'own' | null>(null)
  const toggle = (g: 'how' | 'own') => setGuide(cur => (cur === g ? null : g))
  const showConnect = !!step.connect && step.status !== 'done' && step.canOpen
  const manual = manualText(step.manual, manualWords)
  return (
    <li className="min-w-0 border-t border-border-default py-3 first:border-t-0 first:pt-0 last:pb-0 space-y-2">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={step.status} map={STEP_STATUS} />
            <p className="min-w-0 break-words text-sm font-medium text-foreground">{title}</p>
            {step.optional && <span className="text-[11px] text-foreground-muted">{t('setup.optional')}</span>}
          </div>
          <p className="text-sm text-foreground-secondary">{why}</p>
          {step.detail && <p className="[overflow-wrap:anywhere] text-xs text-foreground-muted">{step.detail}</p>}
          {manual && <p className="text-xs text-blue-700 dark:text-blue-400">{manual}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {showConnect ? (
          <GoLink href={step.connect!} external={false} primary>
            {t('setup.connect')}
          </GoLink>
        ) : step.canOpen ? (
          <GoLink href={step.href} external={step.external} primary={step.status === 'todo' || step.status === 'needs_attention'}>
            {step.status === 'done' ? tc('actions.edit') : t('setup.open')}
          </GoLink>
        ) : (
          <span className="text-xs text-foreground-muted">{t('setup.noAccess')}</span>
        )}
        <ManualControls state={step.manual?.state ?? null} canWrite={canWrite} busy={busy} onSave={m => onSave(step.id, m)} />
        {step.howTo && (
          <GuideToggle open={guide === 'how'} onClick={() => toggle('how')}>
            {t('setup.howTo')}
          </GuideToggle>
        )}
        {step.ownCredentials && (
          <GuideToggle open={guide === 'own'} onClick={() => toggle('own')}>
            {t('setup.ownCredentials')}
          </GuideToggle>
        )}
      </div>
      {guide === 'how' && step.howTo && <HowToGuide h={step.howTo} />}
      {guide === 'own' && step.ownCredentials && <OwnCredentialsGuide g={step.ownCredentials} />}
    </li>
  )
}

function StoreGuide({ data, reload }: { data: GuidePayload; reload: () => Promise<void> }) {
  const t = useTranslations('admin.core')
  const canWrite = useCanWrite('setup_guide') && data.canWrite
  const [filter, setFilter] = useState<Filter>('all')
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useActionToast()
  const save = useCallback(
    async (id: string, m: Manual) => {
      setBusy(id)
      const r = await api(`/api/admin/setup-guide/${encodeURIComponent(id)}`, { method: 'PATCH', json: m })
      setBusy(null)
      if (!r.ok) return toast.result(r)
      await reload()
    },
    [reload, toast]
  )
  const shown = (s: ResolvedStep) => filter === 'all' || s.status === filter
  const filterCount = (f: Filter) => (f === 'all' ? data.counts.total : data.counts[f])
  return (
    <div className="space-y-4">
      <div data-tour="setup.progress">
        <ProgressHeader counts={data.counts} />
      </div>
      <div data-tour="setup.filters" className="flex flex-wrap gap-2" role="group" aria-label={t('setup.filterSteps')}>
        {FILTERS.map(f => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`relative hit-44 rounded-full border px-3 py-1 text-xs font-medium transition-colors max-md:min-h-control max-md:py-2 ${
              filter === f.id ? 'border-accent-500 bg-accent-500/10 text-accent-700 dark:text-accent-300' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'
            }`}
          >
            {t(`setup.filters.${f.key}`)} <span className="tabular-nums text-foreground-muted">{filterCount(f.id)}</span>
          </button>
        ))}
      </div>
      {/* i18n-keys: admin.core.setup.filters.* */}
      {/* i18n-keys: admin.core.setup.sections.* */}
      <div data-tour="setup.steps" className="space-y-4">
      {data.sections.map(sec => {
        const steps = data.steps.filter(s => s.section === sec.id)
        const visible = steps.filter(shown)
        if (!visible.length) return null
        const open = steps.filter(s => OPEN.includes(s.status) && !s.optional).length
        return (
          <CollapsibleSection key={`${sec.id}:${filter}`} title={t.has(`setup.sections.${sec.id}`) ? t(`setup.sections.${sec.id}`) : sec.title} count={open} defaultOpen={filter !== 'all' || open > 0}>
            <ul>
              {visible.map(s => (
                <StepRow key={s.id} step={s} canWrite={canWrite} busy={busy === s.id} onSave={save} />
              ))}
            </ul>
          </CollapsibleSection>
        )
      })}
      </div>
      {data.steps.every(s => !shown(s)) && <p className="py-8 text-center text-sm text-foreground-muted">{t('setup.noSteps')}</p>}
    </div>
  )
}

export default function SetupGuideClient({ initial }: { initial: GuidePayload }) {
  const t = useTranslations('admin.core')
  const [data, setData] = useState(initial)
  const reload = useCallback(async () => {
    const r = await api<GuidePayload>('/api/admin/setup-guide')
    if (r.ok) setData(r.data)
  }, [])
  return (
    <PageBody>
      <PageHeader title={t('setup.title')} description={t('setup.description')} />
      <StoreGuide data={data} reload={reload} />
    </PageBody>
  )
}
