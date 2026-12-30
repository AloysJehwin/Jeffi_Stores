'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO, type Locale } from '@jeffi/i18n'
import type { GlossaryFilter, GlossaryPage, GlossaryTerm } from '@/lib/i18n/content/glossary'
import type { TranslationEngine } from '@/lib/i18n/content/queue'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, api } from '@/components/admin/kit/core'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { Card } from '@/components/admin/kit/layout'
import { FormButton, TextInput } from '@/components/admin/kit/form'
import { Pager } from '@/components/admin/kit/pager'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { statusOf } from './TranslationsPanel'
import { inr, useRunTranslation } from './run'

// Catalog terms (attribute, spec and option names and values) in one language at a time: edit, approve or translate.

const FILTERS: GlossaryFilter[] = ['all', 'review', 'missing', 'human']

export default function GlossaryEditor() {
  const t = useTranslations('admin.content.glossary')
  const tt = useTranslations('admin.content.translations')
  const toast = useActionToast()
  const run = useRunTranslation()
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
  const [replace, setReplace] = useState<{ engine: TranslationEngine; term: GlossaryTerm } | null>(null)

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

  const dropDraft = (term: GlossaryTerm) => setDrafts(d => Object.fromEntries(Object.entries(d).filter(([k]) => k !== `${term.id}|${active}`)))

  async function save(key: string, term: GlossaryTerm, text: string, done: string) {
    setBusy(key)
    const res = await api<{ code?: string }>('/api/admin/translations', { method: 'PUT', json: { entity: 'catalog_term', id: term.id, field: 'text', locale: active, text } }).catch(() => null)
    setBusy(null)
    if (!res?.ok) return toast.error(res?.data?.code === 'wrong_script' ? tt('wrongScript', { language }) : (res?.data?.error ?? tt('failed')))
    dropDraft(term)
    toast.success(done)
    await load()
  }

  async function translate(engine: TranslationEngine, term: GlossaryTerm) {
    setBusy(`${engine}:${term.id}|${active}`)
    const force = term.translations[active]?.status === 'ready'
    await run([{ entity: 'catalog_term', id: term.id, engine, fields: ['text'], locale: active, ...(force ? { force } : {}) }])
    setBusy(null)
    dropDraft(term)
    await load()
  }

  // The owner's own words are replaced only after they say so.
  const ask = (engine: TranslationEngine, term: GlossaryTerm) => (term.translations[active]?.origin === 'human' ? setReplace({ engine, term }) : void translate(engine, term))

  return (
    <Card>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <AdminSelect
            ariaLabel={tt('language')}
            className="w-44"
            sm
            value={active}
            onChange={value => {
              setLocale(value as Locale)
              setPage(1)
            }}
            options={targets.map(l => ({ value: l, label: LOCALE_INFO[l]?.english ?? l }))}
          />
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
                      <FormButton type="button" disabled={busy !== null} pending={busy === `approve:${key}`} onClick={() => save(`approve:${key}`, term, cell!.text!, t('approved'))}>
                        {t('approve')}
                      </FormButton>
                    ) : (
                      <FormButton type="button" disabled={!dirty || busy !== null} pending={busy === `save:${key}`} pendingLabel={tt('saving')} onClick={() => save(`save:${key}`, term, value, tt('saved'))}>
                        {tt('save')}
                      </FormButton>
                    )}
                    <FormButton type="button" variant="secondary" disabled={busy !== null} pending={busy === `free:${key}`} pendingLabel={tt('translating')} onClick={() => ask('free', term)}>
                      {tt('translate')}
                    </FormButton>
                    {data.ai && (
                      <FormButton type="button" variant="secondary" disabled={busy !== null} pending={busy === `ai:${key}`} pendingLabel={tt('translating')} onClick={() => ask('ai', term)}>
                        {term.priceInr ? tt('aiTranslateCost', { amount: inr(term.priceInr) }) : tt('aiTranslate')}
                      </FormButton>
                    )}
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
      <ConfirmDialog
        open={!!replace}
        title={tt('replaceTitle')}
        message={tt('replaceMessage')}
        confirmLabel={tt('replaceConfirm')}
        onClose={yes => {
          const asked = replace
          setReplace(null)
          if (yes && asked) void translate(asked.engine, asked.term)
        }}
      />
    </Card>
  )
}
