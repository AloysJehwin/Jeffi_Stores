'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO, type Locale } from '@jeffi/i18n'
import type { GlossaryFilter, GlossaryPage, GlossaryTerm } from '@/lib/i18n/content/glossary'
import { Badge, api } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { FormButton, TextInput } from '@/components/admin/kit/form'
import { Pager } from '@/components/admin/kit/pager'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { statusOf } from './TranslationsPanel'

// Catalog terms (attribute, spec and option names and values) in one language at a time: edit, approve or re-translate.

const FILTERS: GlossaryFilter[] = ['all', 'review', 'missing', 'human']

export default function GlossaryEditor() {
  const t = useTranslations('admin.content.glossary')
  const tt = useTranslations('admin.content.translations')
  const toast = useActionToast()
  const canWrite = useCanWrite('products')
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<GlossaryFilter>('all')
  const [locale, setLocale] = useState<Locale | null>(null)
  const [page, setPage] = useState(1)
  const [data, setData] = useState<GlossaryPage | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const load = useCallback(async () => {
    setLoading(true)
    const qs = new URLSearchParams({ q, filter, page: String(page), ...(locale ? { locale } : {}) })
    const res = await api<GlossaryPage>(`/api/admin/translations/glossary?${qs}`).catch(() => null)
    setLoading(false)
    if (res?.ok) {
      setData(res.data)
      setError(false)
    } else setError(true)
  }, [q, filter, page, locale])

  useEffect(() => {
    void load()
  }, [load])

  if (!data) {
    return (
      <Card>
        <p className="text-sm text-foreground-muted">{error ? tt('loadFailed') : tt('loading')}</p>
      </Card>
    )
  }
  const { targets } = data.locales
  if (!targets.length) {
    return (
      <Card>
        <p className="text-sm text-foreground-muted">{tt('noTargets')}</p>
      </Card>
    )
  }
  const active = locale && targets.includes(locale) ? locale : targets[0]
  const language = LOCALE_INFO[active]?.english ?? active

  async function send(method: 'PUT' | 'POST', key: string, term: GlossaryTerm, body: Record<string, unknown>, done: (res: any) => string) {
    setBusy(key)
    const res = await api('/api/admin/translations', { method, json: { entity: 'catalog_term', id: term.id, field: 'text', locale: active, ...body } }).catch(() => null)
    setBusy(null)
    if (!res?.ok) return toast.error(res?.data?.error ?? tt('failed'))
    setDrafts(d => Object.fromEntries(Object.entries(d).filter(([k]) => k !== `${term.id}|${active}`)))
    toast.success(done(res.data))
    await load()
  }

  return (
    <Card>
      <div className="space-y-4">
        <div role="group" aria-label={tt('languages')} className="flex flex-wrap gap-2">
          {targets.map(l => (
            <button
              key={l}
              type="button"
              aria-pressed={l === active}
              onClick={() => {
                setLocale(l)
                setPage(1)
              }}
              className={`rounded-full border px-3 py-1 text-sm transition-colors ${l === active ? 'border-accent-500 bg-accent-500/10 text-foreground font-medium' : 'border-border-default text-foreground-muted hover:bg-surface-secondary'}`}
            >
              {LOCALE_INFO[l]?.english ?? l}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <TextInput type="search" aria-label={t('search')} placeholder={t('search')} value={search} onChange={e => setSearch(e.target.value)} className="max-w-xs" />
          <SegmentedControl
            ariaLabel={t('filterLabel')}
            options={FILTERS.map(f => ({ value: f, label: t(`filters.${f}`) }))}
            value={filter}
            onChange={f => {
              setFilter(f)
              setPage(1)
            }}
          />
        </div>

        {!data.terms.length && <p className="text-sm text-foreground-muted">{q || filter !== 'all' ? t('empty') : t('emptyCatalog')}</p>}
        <ul className="divide-y divide-border-default">
          {data.terms.map(term => {
            const cell = term.translations[active]
            const st = statusOf(cell)
            const key = `${term.id}|${active}`
            const value = drafts[key] ?? cell?.text ?? ''
            const dirty = key in drafts && drafts[key] !== (cell?.text ?? '')
            const approvable = !dirty && !!cell?.text && cell.origin === 'machine'
            return (
              <li key={term.id} className="grid gap-2 py-3 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] md:items-center">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground" title={term.text}>
                    {term.text}
                  </p>
                  <Badge tone={st.tone}>{tt(`status.${st.key}`)}</Badge>
                </div>
                <TextInput
                  aria-label={t('translationOf', { term: term.text, language })}
                  placeholder={tt('placeholder')}
                  readOnly={!canWrite}
                  value={value}
                  onChange={e => setDrafts(d => ({ ...d, [key]: e.target.value }))}
                />
                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    {approvable ? (
                      <FormButton type="button" disabled={busy !== null} pending={busy === `approve:${key}`} onClick={() => send('PUT', `approve:${key}`, term, { text: cell!.text }, () => t('approved'))}>
                        {t('approve')}
                      </FormButton>
                    ) : (
                      <FormButton type="button" disabled={!dirty || busy !== null} pending={busy === `save:${key}`} pendingLabel={tt('saving')} onClick={() => send('PUT', `save:${key}`, term, { text: value }, () => tt('saved'))}>
                        {tt('save')}
                      </FormButton>
                    )}
                    <FormButton type="button" variant="secondary" disabled={busy !== null} pending={busy === `redo:${key}`} onClick={() => send('POST', `redo:${key}`, term, {}, d => tt('queued', { count: d?.queued ?? 0 }))}>
                      {tt('retranslate')}
                    </FormButton>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <Pager
          noun={t('noun')}
          control={{ page: data.page, pageSize: data.pageSize, total: data.total, hasNext: data.page * data.pageSize < data.total, loading, setPage }}
        />
      </div>
    </Card>
  )
}
