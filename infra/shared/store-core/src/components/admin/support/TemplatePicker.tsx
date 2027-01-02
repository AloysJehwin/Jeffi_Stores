'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Loader2, Search, SendHorizontal } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Popover from '@/components/ui/Popover'
import type { TemplateOption } from '@/lib/support/inbox-types'
import { useOpsApi } from './ops-api'
import { bodyTokens, firstNameOf, fillBody, loadTemplatesFrom, variableKeys, type TemplateList } from './templates'

/** A first entry that is not a template: the writer's own words sent in an approved template (Support's reply). */
export interface FreeTextOption {
  /** Its name, first in the list. */
  name: string
  /** One line under the name. */
  hint: string
  /** The words, held by the caller (who clears them once sent). */
  value: string
  /** The field that edits them, with the caller's tools. */
  field: ReactNode
  /** The template the words go out in (left out of the list): its body is the preview, the words its first placeholder. */
  previewSlug?: string
  /** Resolves true when sent. Throw or resolve false to keep the words. */
  onSend: (text: string) => Promise<boolean | void>
}

interface Props {
  /** Resolves true when sent (the picker then resets). Throw or resolve false to keep the form. */
  onSend: (slug: string, variables: Record<string, string>) => Promise<boolean | void>
  /** Prefills {{1}}. */
  customerName?: string | null
  /** Blocks Send with a reason shown under the form (e.g. phone not filled in yet). */
  blocked?: string | null
  /** Short line above the picker. */
  intro?: string
  /** Where the list opens: up from a composer, down from a panel at the top. */
  menu?: 'up' | 'down'
  /** Preselects this template once the list loads, if it is approved, with these values (keyed by placeholder). */
  initialSlug?: string | null
  initialValues?: Record<string, string>
  className?: string
  /** Where the list comes from; default the store's own (`<ops base>/templates`). */
  source?: string
  /** Only these, in this order (the ones that fit the record it is opened on). */
  only?: readonly string[]
  /** The values a template starts with when it is picked; default {{1}} = the first name. */
  fill?: (slug: string) => Record<string, string>
  /** Leaves out templates still waiting for approval. */
  approvedOnly?: boolean
  /** Why an approved template can't be sent here (shown on it, and it can't be picked); null when it can. */
  unavailable?: (tpl: TemplateOption) => string | null
  /** A free-text entry above the templates, preselected. */
  lead?: FreeTextOption
  /** Inside another composer: no bar of its own (border, background, padding). */
  bare?: boolean
}

const humanise = (v: string) => v.replace(/[_.]+/g, ' ').replace(/^\w/, c => c.toUpperCase())

/** Inline template chooser: a searchable attached list, a body preview with an input per placeholder, Send. */
export default function TemplatePicker({ onSend, customerName, blocked, intro, menu = 'up', initialSlug, initialValues, className = '', source, only, fill, approvedOnly, unavailable, lead, bare }: Props) {
  const t = useTranslations('admin.customers')
  const { cfg } = useOpsApi()
  const src = source ?? `${cfg.base}/templates`
  const [list, setList] = useState<TemplateList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [slug, setSlug] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [leadOn, setLeadOn] = useState(!!lead)
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const seeded = useRef(false)

  useEffect(() => {
    let dead = false
    // loadTemplatesFrom throws this English text when the API gives no reason
    loadTemplatesFrom(src).then(l => !dead && setList(l), e => !dead && setError(e instanceof Error && e.message !== 'Could not load templates' ? e.message : t('support.templates.loadFailed')))
    return () => {
      dead = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src])

  useEffect(() => {
    if (!list || seeded.current || !initialSlug) return
    seeded.current = true
    const tpl = list.templates.find(x => x.slug === initialSlug && x.approved)
    if (!tpl) return
    setSlug(tpl.slug)
    setLeadOn(false)
    setValues(initialValues ?? fill?.(tpl.slug) ?? {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, initialSlug])

  const chosen = useMemo(() => (leadOn ? null : list?.templates.find(tpl => tpl.slug === slug) ?? null), [list, slug, leadOn])
  const tokens = useMemo(() => (chosen ? bodyTokens(chosen.body) : []), [chosen])
  const keys = useMemo(() => (chosen ? variableKeys(chosen) : []), [chosen])
  const waiting = list?.provider === 'twilio' || list?.provider === 'aws' ? t('support.templates.waiting') : t('support.templates.waitingMeta')
  const whyNot = (tpl: TemplateOption) => (tpl.approved ? unavailable?.(tpl) ?? null : waiting)

  const n = q.trim().toLowerCase()
  const filtered = useMemo(() => {
    // The free-text entry stands for its template: not listed twice.
    const all = list?.templates ?? []
    const offered = only ? only.flatMap(s => all.find(x => x.slug === s) ?? []) : all
    return offered.filter(tpl => tpl.slug !== lead?.previewSlug && (!approvedOnly || tpl.approved) && (!n || tpl.name.toLowerCase().includes(n) || tpl.body.toLowerCase().includes(n)))
  }, [list, n, approvedOnly, only, lead?.previewSlug])
  const leadShown = !!lead && (!n || lead.name.toLowerCase().includes(n) || lead.hint.toLowerCase().includes(n))
  const leadTpl = lead?.previewSlug ? list?.templates.find(x => x.slug === lead.previewSlug) ?? null : null

  const pick = (tpl: TemplateOption) => {
    if (whyNot(tpl)) return
    setSlug(tpl.slug)
    setLeadOn(false)
    const first = bodyTokens(tpl.body)[0]
    setValues(fill ? fill(tpl.slug) : first ? { [first]: firstNameOf(customerName) } : {})
    setOpen(false)
    setQ('')
  }
  const pickLead = () => {
    setLeadOn(true)
    setSlug(null)
    setOpen(false)
    setQ('')
  }

  const missing = tokens.some(tok => !values[tok]?.trim())
  const words = lead?.value.trim() ?? ''
  const canSend = leadOn ? !!words && !sending && !blocked : !!chosen && chosen.approved && !missing && !sending && !blocked

  const send = async () => {
    if (!canSend) return
    setSending(true)
    try {
      if (leadOn && lead) {
        await lead.onSend(words)
        return
      }
      if (!chosen) return
      const vars: Record<string, string> = {}
      tokens.forEach((tok, i) => (vars[keys[i]] = values[tok].trim()))
      const ok = await onSend(chosen.slug, vars)
      if (ok !== false) {
        setSlug(null)
        setValues({})
      }
    } catch {
      /* the caller shows the error */
    } finally {
      setSending(false)
    }
  }

  const leadPreview = leadTpl ? fillBody(leadTpl.body, { [bodyTokens(leadTpl.body)[0] ?? '1']: words }) : null

  return (
    <div className={`space-y-2.5 ${bare ? '' : 'shrink-0 border-t border-border-default bg-surface px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]'} ${className}`}>
      {intro && <p className="text-xs text-foreground-muted">{intro}</p>}
      {error && <p className="text-xs text-red-500 [overflow-wrap:anywhere]">{error}</p>}
      <div ref={box}>
        <div className="relative">
          <Search className="w-4 h-4 absolute start-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" />
          <input
            value={open ? q : leadOn && lead ? lead.name : chosen?.name ?? q}
            onFocus={() => {
              setOpen(true)
              setQ('')
            }}
            onChange={e => {
              setQ(e.target.value)
              setOpen(true)
            }}
            onKeyDown={e => {
              // Closes the list, not a dialog around it.
              if (e.key === 'Escape' && open) {
                e.stopPropagation()
                setOpen(false)
              }
            }}
            placeholder={list ? t('support.templates.search') : t('support.templates.loading')}
            aria-label={t('support.templates.search')}
            role="combobox"
            aria-expanded={open}
            className="w-full h-9 max-md:h-control ps-8 pe-8 rounded-lg border border-border-default bg-surface-elevated text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400"
          />
          <ChevronDown className="w-4 h-4 absolute end-2.5 top-1/2 -translate-y-1/2 text-foreground-muted pointer-events-none" />
        </div>
        {open && (
          <Popover as="ul" open anchor={box} placement={menu === 'up' ? 'top-start' : 'bottom-start'} sameWidth onDismiss={() => setOpen(false)} role="listbox" className="max-h-64 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated shadow-xl divide-y divide-border-default">
            {leadShown && lead && (
              <li role="option" aria-selected={leadOn}>
                <button type="button" onClick={pickLead} className="w-full px-3 py-2 max-md:min-h-control text-start hover:bg-surface-secondary">
                  <span className="block truncate text-sm font-medium text-foreground">{lead.name}</span>
                  <span className="mt-0.5 block text-xs text-foreground-muted [overflow-wrap:anywhere]">{lead.hint}</span>
                </button>
              </li>
            )}
            {!list && <li className="px-3 py-3 text-xs text-foreground-muted flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('support.templates.loadingShort')}</li>}
            {list && filtered.length === 0 && !leadShown && <li className="px-3 py-3 text-xs text-foreground-muted">{list.templates.length ? t('support.templates.noMatch') : t('support.templates.none')}</li>}
            {filtered.map(tpl => (
              <li key={tpl.slug} role="option" aria-selected={tpl.slug === slug && !leadOn} aria-disabled={!!whyNot(tpl)}>
                <button
                  type="button"
                  disabled={!!whyNot(tpl)}
                  onClick={() => pick(tpl)}
                  className="w-full text-start px-3 py-2 max-md:min-h-control hover:bg-surface-secondary disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                >
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground truncate">{tpl.name}</span>
                    {!tpl.approved && <span className="shrink-0 text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded px-1.5 py-0.5">{waiting}</span>}
                  </span>
                  <span dir="auto" className="block text-xs text-foreground-muted line-clamp-2 mt-0.5 [overflow-wrap:anywhere]">{tpl.body}</span>
                  {tpl.approved && whyNot(tpl) && <span className="mt-0.5 block text-[11px] font-medium text-amber-700 dark:text-amber-400 [overflow-wrap:anywhere]">{whyNot(tpl)}</span>}
                </button>
              </li>
            ))}
          </Popover>
        )}
      </div>
      {leadOn && lead && (
        <div className="space-y-2">
          {lead.field}
          {leadPreview && words && (
            <p dir="auto" data-testid="template-preview" className="rounded-xl border border-border-default bg-surface-secondary px-3 py-2 text-sm text-foreground whitespace-pre-wrap break-words">
              {leadPreview}
            </p>
          )}
        </div>
      )}
      {chosen && (
        <div className="space-y-2">
          <p dir="auto" data-testid="template-preview" className="rounded-xl border border-border-default bg-surface-secondary px-3 py-2 text-sm text-foreground whitespace-pre-wrap break-words">
            {fillBody(chosen.body, values)}
          </p>
          {tokens.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {tokens.map((tok, i) => (
                <label key={tok} className="block min-w-0">
                  <span className="block text-[11px] text-foreground-muted">{/^\d+$/.test(keys[i]) ? `{{${tok}}}` : humanise(keys[i])}</span>
                  <input
                    value={values[tok] ?? ''}
                    onChange={e => setValues(v => ({ ...v, [tok]: e.target.value }))}
                    aria-label={t('support.templates.variable', { name: tok })}
                    className="mt-0.5 w-full h-9 max-md:h-control px-2.5 rounded-lg border border-border-default bg-surface-elevated text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400"
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="flex items-center gap-3">
        <p className="flex-1 min-w-0 text-[11px] text-foreground-muted">{blocked ?? (chosen && missing ? t('support.templates.fillAll') : '')}</p>
        <button
          type="button"
          onClick={send}
          disabled={!canSend}
          className="shrink-0 h-9 max-md:h-control whitespace-nowrap px-4 rounded-lg bg-primary-500 hover:bg-primary-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <SendHorizontal className="w-4 h-4" />}
          {t('support.templates.send')}
        </button>
      </div>
    </div>
  )
}
