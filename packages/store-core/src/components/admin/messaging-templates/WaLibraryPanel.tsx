'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { fieldInputCls } from '@/components/admin/kit/form'
import { Pager, type PagerControl } from '@/components/admin/kit/pager'
import { Sk } from '@/components/admin/kit/skeleton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import WaLibraryRow, { type LibItem } from './WaLibraryRow'

const PAGE = 25
const LANGS = ['en', 'hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'pa', 'ta', 'te', 'ur']
const DOMAINS = ['account', 'appointments', 'festivals', 'helpdesk', 'leads', 'marketing', 'merchants', 'orders', 'payments', 'returns', 'team', 'verticals']
const AUDIENCES = ['customer', 'owner', 'team', 'lead']
const CATEGORIES = ['UTILITY', 'MARKETING']

type Account = { provider: string | null; meta_number: boolean; queued: number; held: number; hourly_limit: number }
type Data = {
  domains: { id: string; count: number }[]
  audiences?: string[]
  total: number
  items: LibItem[]
  account?: Account
}

const toggle = (set: Set<string>, v: string) => {
  const next = new Set(set)
  if (!next.delete(v)) next.add(v)
  return next
}

// i18n-keys: admin.marketing.waLibrary.domain.*
// i18n-keys: admin.marketing.waLibrary.lang.*
// i18n-keys: admin.marketing.waLibrary.audience.*
// i18n-keys: admin.marketing.waLibrary.category.*
/** Browse the WhatsApp template library and add templates to this store (queued for Meta). Inline, not a dialog. */
export default function WaLibraryPanel({ api, onChanged, onClose, note }: { api: string; onChanged?: () => void; onClose?: () => void; note?: ReactNode }) {
  const t = useTranslations('admin.marketing.waLibrary')
  const { showToast } = useToast()
  // The pages open it only for templates:write; adding and removing stay hidden without it all the same.
  const canWrite = useCanWrite('templates')
  const [q, setQ] = useState('')
  const [qSent, setQSent] = useState('')
  const [domain, setDomain] = useState('')
  const [audience, setAudience] = useState('')
  const [category, setCategory] = useState('')
  const [lang, setLang] = useState('en')
  const [addedOnly, setAddedOnly] = useState(false)
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [langs, setLangs] = useState<Set<string>>(new Set(['en']))
  const [langsTouched, setLangsTouched] = useState(false)
  const [busy, setBusy] = useState<'add' | 'remove' | null>(null)
  // Selection spans pages, so keep every item seen to know which selected ones have a queued copy.
  const seen = useRef(new Map<string, LibItem>())
  const latest = useRef(0)

  // Search waits for a pause in typing and goes back to the first page.
  useEffect(() => {
    const id = setTimeout(() => {
      setQSent(q.trim())
      setOffset(0)
    }, 300)
    return () => clearTimeout(id)
  }, [q])

  const load = useCallback(async (quiet = false) => {
    const mine = ++latest.current
    if (!quiet) {
      setLoading(true)
      setFailed(false)
    }
    const p = new URLSearchParams({ offset: String(offset), limit: String(PAGE), lang })
    if (domain) p.set('domain', domain)
    if (audience) p.set('audience', audience)
    if (category) p.set('category', category)
    if (qSent) p.set('q', qSent)
    if (addedOnly) p.set('added', '1')
    try {
      const res = await fetch(`${api}?${p.toString()}`)
      if (!res.ok) throw new Error(String(res.status))
      const next = (await res.json()) as Data
      if (mine !== latest.current) return
      next.items.forEach(i => seen.current.set(i.slug, i))
      setData(next)
    } catch {
      if (mine === latest.current && !quiet) setFailed(true)
    } finally {
      if (mine === latest.current) setLoading(false)
    }
  }, [api, offset, lang, domain, audience, category, qSent, addedOnly])

  useEffect(() => {
    load()
  }, [load])

  // A filter change starts again at the first page.
  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setOffset(0)
  }

  const pickLang = (v: string) => {
    setLang(v)
    setOffset(0)
    if (!langsTouched) setLangs(new Set(v === 'en' ? ['en'] : ['en', v]))
  }

  const queuedOf = (slug: string) => Object.entries(seen.current.get(slug)?.added ?? {}).filter(([, a]) => a.state === 'queued').map(([l]) => l)

  const acting = async (method: 'POST' | 'DELETE') => {
    setBusy(method === 'POST' ? 'add' : 'remove')
    try {
      // Add takes the chosen languages; remove takes each template's queued copies, whatever the languages.
      const templates = method === 'POST'
        ? [...selected].map(slug => ({ slug, locales: LANGS.filter(l => langs.has(l)) }))
        : [...selected].flatMap(slug => (queuedOf(slug).length ? [{ slug, locales: queuedOf(slug) }] : []))
      const body = { templates }
      const res = await fetch(api, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(t('toast.failed', { reason: String(out?.message || out?.error || res.status) }), 'error')
        return
      }
      if (method === 'DELETE') showToast(t('toast.removed', { count: out.removed ?? 0 }), 'success')
      else {
        const skipped = Array.isArray(out.skipped) ? out.skipped.length : 0
        showToast(skipped ? t('toast.addedSkipped', { queued: out.queued ?? 0, skipped }) : t('toast.added', { queued: out.queued ?? 0 }), 'success')
      }
      setSelected(new Set())
      await load(true)
      onChanged?.()
    } catch (e) {
      showToast(t('toast.failed', { reason: e instanceof Error ? e.message : String(e) }), 'error')
    } finally {
      setBusy(null)
    }
  }

  const word = (group: string, key: string) => (t.has(`${group}.${key}`) ? t(`${group}.${key}`) : key)
  const all = (label: string) => ({ value: '', label })
  const domainOptions = useMemo(() => {
    const counts = new Map((data?.domains ?? []).map(d => [d.id, d.count]))
    const ids = [...new Set([...DOMAINS, ...counts.keys()])]
    return [all(t('filters.allDomains')), ...ids.map(id => ({ value: id, label: counts.has(id) ? `${word('domain', id)} (${counts.get(id)})` : word('domain', id) }))]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.domains, t])

  const items = data?.items ?? []
  const account = data?.account
  const hasQueued = [...selected].some(s => queuedOf(s).length > 0)
  const control: PagerControl = {
    page: Math.floor(offset / PAGE) + 1,
    pageSize: PAGE,
    total: data?.total ?? null,
    hasNext: offset + PAGE < (data?.total ?? 0),
    loading,
    setPage: p => setOffset(Math.max(0, (p - 1) * PAGE)),
  }
  const toggleCls = (on: boolean) =>
    `inline-flex h-control items-center rounded-lg border px-3 text-sm font-medium transition-colors ${on ? 'border-accent-500 bg-accent-500/10 text-accent-600' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`

  return (
    <section className="rounded-xl border border-border-default bg-surface-elevated">
      <div className="space-y-3 border-b border-border-default p-4">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold text-foreground">{t('title')}</h2>
          {onClose && (
            <button type="button" onClick={onClose} aria-label={t('close')} className="rounded-lg p-1.5 text-foreground-muted hover:bg-surface-secondary">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <p className="text-sm text-foreground-secondary">{t('intro')}</p>
        {account && !account.meta_number && (
          <p role="status" className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
            {t('noNumber')}
          </p>
        )}
        {account && (account.queued > 0 || account.held > 0) && (
          <p className="flex flex-wrap gap-x-4 text-xs text-foreground-muted">
            {account.queued > 0 && <span>{t('waiting', { count: account.queued })}</span>}
            {account.held > 0 && <span>{t('held', { count: account.held })}</span>}
            {account.hourly_limit > 0 && <span>{t('hourly', { count: account.hourly_limit })}</span>}
          </p>
        )}
        {note && <div className="text-sm text-foreground-secondary">{note}</div>}
        <div className="flex flex-wrap items-center gap-2">
          <input
            className={`${fieldInputCls} !w-auto min-w-[12rem] flex-1`}
            aria-label={t('filters.search')}
            placeholder={t('filters.searchPlaceholder')}
            value={q}
            onChange={e => setQ(e.target.value)}
          />
          <AdminSelect className="w-44" ariaLabel={t('filters.domain')} value={domain} onChange={filter(setDomain)} options={domainOptions} />
          <AdminSelect
            className="w-40"
            ariaLabel={t('filters.audience')}
            value={audience}
            onChange={filter(setAudience)}
            options={[all(t('filters.allAudiences')), ...(data?.audiences ?? AUDIENCES).map(a => ({ value: a, label: word('audience', a) }))]}
          />
          <AdminSelect
            className="w-40"
            ariaLabel={t('filters.category')}
            value={category}
            onChange={filter(setCategory)}
            options={[all(t('filters.allCategories')), ...CATEGORIES.map(c => ({ value: c, label: word('category', c) }))]}
          />
          <AdminSelect
            className="w-44"
            ariaLabel={t('filters.language')}
            value={lang}
            onChange={pickLang}
            options={LANGS.map(l => ({ value: l, label: `${t('filters.language')}: ${word('lang', l)}` }))}
          />
          <button type="button" aria-pressed={addedOnly} className={toggleCls(addedOnly)} onClick={() => filter(setAddedOnly)(!addedOnly)}>
            {t('filters.addedOnly')}
          </button>
        </div>
      </div>

      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border-default bg-surface-elevated px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('bar.languages')}>
          <span className="me-1 text-xs font-medium text-foreground-muted">{t('bar.languages')}</span>
          {LANGS.map(l => (
            <button
              key={l}
              type="button"
              aria-pressed={langs.has(l)}
              title={word('lang', l)}
              className={`rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${langs.has(l) ? 'border-accent-500 bg-accent-500/10 text-accent-600' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
              onClick={() => {
                setLangsTouched(true)
                setLangs(s => toggle(s, l))
              }}
            >
              {word('lang', l)}
            </button>
          ))}
        </div>
        <span className="text-sm tabular-nums text-foreground-secondary">{t('bar.summary', { templates: selected.size, languages: langs.size })}</span>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {selected.size > 0 && (
            <button type="button" className={toggleCls(false)} onClick={() => setSelected(new Set())}>
              {t('bar.clear')}
            </button>
          )}
          {canWrite && hasQueued && (
            <button type="button" className={toggleCls(false)} disabled={!!busy} onClick={() => acting('DELETE')}>
              {busy === 'remove' ? t('bar.removing') : t('bar.remove')}
            </button>
          )}
          {canWrite && (
            <button
              type="button"
              disabled={!!busy || selected.size === 0 || langs.size === 0}
              onClick={() => acting('POST')}
              className="inline-flex h-control items-center rounded-lg bg-accent-500 px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === 'add' ? t('bar.adding') : t('bar.add')}
            </button>
          )}
        </div>
      </div>

      {loading && !data &&
        Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="space-y-2 border-b border-border-default px-4 py-3">
            <Sk className="h-3.5 w-1/3" />
            <Sk className="h-3 w-2/3" />
            <Sk className="h-10 w-full" />
          </div>
        ))}
      {failed && (
        <div className="p-8 text-center">
          <p className="text-sm font-medium text-foreground">{t('list.loadFailed')}</p>
          <button type="button" onClick={() => void load()} className="mt-2 text-xs font-medium text-accent-600 hover:text-accent-700">
            {t('list.retry')}
          </button>
        </div>
      )}
      {!failed && data && items.length === 0 && !loading && (
        <p className="p-8 text-center text-sm text-foreground-muted">{addedOnly ? t('list.emptyAdded') : t('list.empty')}</p>
      )}
      {!failed && items.length > 0 && (
        <ul className={loading ? 'opacity-60 transition-opacity' : undefined}>
          {items.map(it => (
            <WaLibraryRow key={it.slug} item={it} checked={selected.has(it.slug)} onToggle={() => setSelected(s => toggle(s, it.slug))} />
          ))}
        </ul>
      )}
      {!failed && data && <Pager className="px-4 pb-3" control={control} noun={t('list.noun')} />}
    </section>
  )
}
