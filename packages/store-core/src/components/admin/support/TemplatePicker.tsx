'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Loader2, Search, SendHorizontal } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Popover from '@/components/ui/Popover'
import type { TemplateOption } from '@/lib/support/inbox-types'
import { useOpsApi } from './ops-api'
import { bodyTokens, firstNameOf, fillBody, loadTemplates, variableKeys, type TemplateList } from './templates'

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
}

const humanise = (v: string) => v.replace(/[_.]+/g, ' ').replace(/^\w/, c => c.toUpperCase())

/** Inline template chooser: a searchable attached list, a body preview with an input per placeholder, Send. */
export default function TemplatePicker({ onSend, customerName, blocked, intro, menu = 'up', initialSlug, initialValues, className = '' }: Props) {
  const t = useTranslations('admin.customers')
  const { cfg } = useOpsApi()
  const [list, setList] = useState<TemplateList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [slug, setSlug] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const seeded = useRef(false)

  useEffect(() => {
    let dead = false
    // loadTemplates throws this English text when the API gives no reason
    loadTemplates(cfg.base).then(l => !dead && setList(l), e => !dead && setError(e instanceof Error && e.message !== 'Could not load templates' ? e.message : t('support.templates.loadFailed')))
    return () => {
      dead = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.base])

  useEffect(() => {
    if (!list || seeded.current || !initialSlug) return
    seeded.current = true
    const tpl = list.templates.find(x => x.slug === initialSlug && x.approved)
    if (!tpl) return
    setSlug(tpl.slug)
    setValues(initialValues ?? {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, initialSlug])

  const chosen = useMemo(() => list?.templates.find(tpl => tpl.slug === slug) ?? null, [list, slug])
  const tokens = useMemo(() => (chosen ? bodyTokens(chosen.body) : []), [chosen])
  const keys = useMemo(() => (chosen ? variableKeys(chosen) : []), [chosen])
  const waiting = list?.provider === 'twilio' || list?.provider === 'aws' ? t('support.templates.waiting') : t('support.templates.waitingMeta')

  const filtered = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (list?.templates ?? []).filter(tpl => !n || tpl.name.toLowerCase().includes(n) || tpl.body.toLowerCase().includes(n))
  }, [list, q])

  const pick = (tpl: TemplateOption) => {
    if (!tpl.approved) return
    setSlug(tpl.slug)
    const first = bodyTokens(tpl.body)[0]
    setValues(first ? { [first]: firstNameOf(customerName) } : {})
    setOpen(false)
    setQ('')
  }

  const missing = tokens.some(tok => !values[tok]?.trim())
  const canSend = !!chosen && chosen.approved && !missing && !sending && !blocked

  const send = async () => {
    if (!chosen || !canSend) return
    setSending(true)
    try {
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

  return (
    <div className={`shrink-0 border-t border-border-default bg-surface px-3 py-3 space-y-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${className}`}>
      {intro && <p className="text-xs text-foreground-muted">{intro}</p>}
      {error && <p className="text-xs text-red-500 [overflow-wrap:anywhere]">{error}</p>}
      <div ref={box}>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" />
          <input
            value={open ? q : chosen?.name ?? q}
            onFocus={() => {
              setOpen(true)
              setQ('')
            }}
            onChange={e => {
              setQ(e.target.value)
              setOpen(true)
            }}
            placeholder={list ? t('support.templates.search') : t('support.templates.loading')}
            aria-label={t('support.templates.search')}
            role="combobox"
            aria-expanded={open}
            className="w-full h-9 pl-8 pr-8 rounded-lg border border-border-default bg-surface-elevated text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400"
          />
          <ChevronDown className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 text-foreground-muted pointer-events-none" />
        </div>
        {open && (
          <Popover as="ul" open anchor={box} placement={menu === 'up' ? 'top-start' : 'bottom-start'} sameWidth onDismiss={() => setOpen(false)} role="listbox" className="max-h-64 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated shadow-xl divide-y divide-border-default">
            {!list && <li className="px-3 py-3 text-xs text-foreground-muted flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('support.templates.loadingShort')}</li>}
            {list && filtered.length === 0 && <li className="px-3 py-3 text-xs text-foreground-muted">{list.templates.length ? t('support.templates.noMatch') : t('support.templates.none')}</li>}
            {filtered.map(tpl => (
              <li key={tpl.slug} role="option" aria-selected={tpl.slug === slug} aria-disabled={!tpl.approved}>
                <button
                  type="button"
                  disabled={!tpl.approved}
                  onClick={() => pick(tpl)}
                  className="w-full text-left px-3 py-2 hover:bg-surface-secondary disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                >
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground truncate">{tpl.name}</span>
                    {!tpl.approved && <span className="shrink-0 text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded px-1.5 py-0.5">{waiting}</span>}
                  </span>
                  <span className="block text-xs text-foreground-muted line-clamp-2 mt-0.5 [overflow-wrap:anywhere]">{tpl.body}</span>
                </button>
              </li>
            ))}
          </Popover>
        )}
      </div>
      {chosen && (
        <div className="space-y-2">
          <p data-testid="template-preview" className="rounded-xl border border-border-default bg-surface-secondary px-3 py-2 text-sm text-foreground whitespace-pre-wrap break-words">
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
                    className="mt-0.5 w-full h-9 px-2.5 rounded-lg border border-border-default bg-surface-elevated text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400"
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
          className="shrink-0 h-9 whitespace-nowrap px-4 rounded-lg bg-primary-500 hover:bg-primary-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <SendHorizontal className="w-4 h-4" />}
          {t('support.templates.send')}
        </button>
      </div>
    </div>
  )
}
