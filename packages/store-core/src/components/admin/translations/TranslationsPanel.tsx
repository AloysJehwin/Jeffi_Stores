'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO, type Locale } from '@jeffi/i18n'
import type { PanelRow, TranslationPanel } from '@/lib/i18n/content/admin'
import { contentEntity, type ContentEntityName } from '@/lib/i18n/content/registry'
import { Badge, api, type Tone } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { FormButton, TextArea } from '@/components/admin/kit/form'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import ContentBackfill from './ContentBackfill'

// Per-record translations: pick a language, read the original, edit or re-translate each field.

const KNOWN_FIELDS = new Set(['name', 'short_description', 'description', 'meta_title', 'meta_description', 'short_name', 'tagline', 'seo_content'])
const stripTags = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const MESSAGE_FIELDS = new Set(['subject', 'subject_template', 'email_subject', 'email_preheader', 'body_template', 'email_body', 'sms_template', 'push_title', 'push_body'])

function statusOf(row: PanelRow | undefined): { key: 'none' | 'pending' | 'machine' | 'human' | 'stale' | 'failed'; tone: Tone } {
  if (!row) return { key: 'none', tone: 'muted' }
  if (row.status === 'pending') return { key: 'pending', tone: 'blue' }
  if (row.status === 'failed') return { key: 'failed', tone: 'red' }
  if (row.status === 'stale') return { key: 'stale', tone: 'amber' }
  return row.origin === 'human' ? { key: 'human', tone: 'green' } : { key: 'machine', tone: 'muted' }
}

export default function TranslationsPanel({ entity, id }: { entity: ContentEntityName; id: string }) {
  const t = useTranslations('admin.content.translations')
  const toast = useActionToast()
  const canWrite = useCanWrite(contentEntity(entity).scopes.write)
  const [panel, setPanel] = useState<TranslationPanel | null>(null)
  const [error, setError] = useState(false)
  const [locale, setLocale] = useState<Locale | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [backfillOpen, setBackfillOpen] = useState(false)

  const load = useCallback(async () => {
    const res = await api<TranslationPanel>(`/api/admin/translations?entity=${entity}&id=${encodeURIComponent(id)}`).catch(() => null)
    if (res?.ok) {
      setPanel(res.data)
      setError(false)
    } else setError(true)
  }, [entity, id])

  useEffect(() => {
    void load()
  }, [load])

  const pending = !!panel?.rows.some(r => r.status === 'pending')
  useEffect(() => {
    if (!pending) return
    const timer = setInterval(() => void load(), 5000)
    return () => clearInterval(timer)
  }, [pending, load])

  if (error && !panel) {
    return (
      <Card title={t('title')}>
        <p className="text-sm text-foreground-muted">{t('loadFailed')}</p>
      </Card>
    )
  }
  if (!panel) {
    return (
      <Card title={t('title')}>
        <p className="text-sm text-foreground-muted">{t('loading')}</p>
      </Card>
    )
  }
  if (!panel.locales.targets.length) {
    return (
      <Card title={t('title')}>
        <p className="text-sm text-foreground-muted">{t('noTargets')}</p>
      </Card>
    )
  }

  const { targets } = panel.locales
  const active = locale && targets.includes(locale) ? locale : targets[0]
  const rowOf = (field: string) => panel.rows.find(r => r.field === field && r.locale === active)
  const dirtyKey = (field: string) => `${field}|${active}`

  async function send(method: 'PUT' | 'POST', key: string, body: Record<string, unknown>, done: (res: any) => string, field?: string) {
    setBusy(key)
    const res = await api('/api/admin/translations', { method, json: { entity, id, ...body } }).catch(() => null)
    setBusy(null)
    if (!res?.ok) return toast.error(res?.data?.error ?? t('failed'))
    if (field) setDrafts(d => Object.fromEntries(Object.entries(d).filter(([k]) => k !== dirtyKey(field))))
    toast.success(done(res.data))
    await load()
  }

  const save = (field: string, text: string) => send('PUT', `save:${field}`, { field, locale: active, text }, () => t('saved'), field)
  const redo = (field?: string) =>
    send('POST', field ? `redo:${field}` : 'redo:all', { locale: active, ...(field ? { field } : {}) }, d => t('queued', { count: d?.queued ?? 0 }), field)

  const { store } = panel
  return (
    <Card
      title={t('title')}
      action={
        canWrite ? (
          <FormButton type="button" variant="secondary" disabled={busy !== null} pending={busy === 'redo:all'} onClick={() => redo()}>
            {t('retranslateAll')}
          </FormButton>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div role="group" aria-label={t('languages')} className="flex flex-wrap gap-2">
          {targets.map(l => (
            <button
              key={l}
              type="button"
              aria-pressed={l === active}
              onClick={() => setLocale(l)}
              className={`rounded-full border px-3 py-1 text-sm transition-colors ${l === active ? 'border-accent-500 bg-accent-500/10 text-foreground font-medium' : 'border-border-default text-foreground-muted hover:bg-surface-secondary'}`}
            >
              {LOCALE_INFO[l]?.english ?? l}
            </button>
          ))}
        </div>

        {panel.fields.map(f => {
          const row = rowOf(f.field)
          const st = statusOf(row)
          const shown = f.kind === 'html' ? stripTags(f.source) : f.source
          const key = dirtyKey(f.field)
          const value = drafts[key] ?? row?.text ?? ''
          const dirty = key in drafts && drafts[key] !== (row?.text ?? '')
          const label = KNOWN_FIELDS.has(f.field) || MESSAGE_FIELDS.has(f.field) ? t(`fields.${f.field}`) : f.field
          return (
            <div key={f.field} className="space-y-2 border-t border-border-default pt-4 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-foreground">{label}</span>
                <span title={row?.lastError ?? undefined}>
                  <Badge tone={st.tone}>{t(`status.${st.key}`)}</Badge>
                </span>
              </div>
              <p className="line-clamp-3 text-xs text-foreground-muted" title={shown}>
                <span className="font-medium">{t('source')}: </span>
                {shown || t('emptySource')}
              </p>
              <TextArea
                aria-label={`${label} (${LOCALE_INFO[active]?.english ?? active})`}
                placeholder={t('placeholder')}
                rows={f.kind === 'short' ? 2 : 5}
                readOnly={!canWrite}
                value={value}
                onChange={e => setDrafts(d => ({ ...d, [key]: e.target.value }))}
              />
              {row?.sourceChanged && row.origin === 'human' && <p className="text-xs text-amber-700 dark:text-amber-400">{t('reviewHint')}</p>}
              {canWrite && (
                <div className="flex flex-wrap gap-2">
                  <FormButton type="button" disabled={!dirty || busy !== null} pending={busy === `save:${f.field}`} pendingLabel={t('saving')} onClick={() => save(f.field, value)}>
                    {t('save')}
                  </FormButton>
                  <FormButton type="button" variant="secondary" disabled={!shown || busy !== null} pending={busy === `redo:${f.field}`} onClick={() => redo(f.field)}>
                    {t('retranslate')}
                  </FormButton>
                </div>
              )}
            </div>
          )
        })}

        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border-default pt-3 text-xs text-foreground-muted">
          <span>{t('footer.pending', { count: store.pending })}</span>
          <span>{t('footer.failed', { count: store.failed })}</span>
          <span>{t('footer.spend', { amount: `₹${store.monthInr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` })}</span>
          {store.paused && <span className="text-amber-700 dark:text-amber-400">{t('footer.paused')}</span>}
        </div>

        <div>
          <button type="button" aria-expanded={backfillOpen} onClick={() => setBackfillOpen(o => !o)} className="text-sm font-medium text-accent-600 hover:underline">
            {t('backfillToggle')}
          </button>
          {backfillOpen && (
            <div className="mt-3 rounded-lg border border-border-default p-4">
              <ContentBackfill />
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
