'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO, type Locale } from '@jeffi/i18n'
import type { PanelRow, TranslationPanel } from '@/lib/i18n/content/admin'
import type { RelatedRecord } from '@/lib/i18n/content/children'
import type { TranslationEngine } from '@/lib/i18n/content/queue'
import type { ContentEntityName, FieldLabel } from '@/lib/i18n/content/registry'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, api, type Tone } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { FormButton, TextArea } from '@/components/admin/kit/form'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import ContentBackfill from './ContentBackfill'
import { humanize, useFieldName } from './names'
import { TRANSLATIONS_CHANGED, inr, needsTranslation, outstanding, useRunTranslation } from './run'

// The Translations tab of one record: pick a language, read the original, edit a field or have it translated.

const OWN_GROUPS = new Set(['page', 'store', 'slide'])
// Write scope domain per entity (site content is Settings).
const WRITE_DOMAIN: Partial<Record<ContentEntityName, string>> = {
  product: 'products', product_faq: 'products', product_media: 'products', catalog_term: 'products',
  category: 'categories', category_faq: 'categories', brand: 'brands', review: 'reviews',
  coupon: 'coupons', offer: 'coupons', payment_offer: 'coupons', campaign: 'campaigns', broadcast: 'mailer',
}
const stripTags = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const language = (l: string) => LOCALE_INFO[l as Locale]?.english ?? l

type StatusRow = Pick<PanelRow, 'status' | 'origin'> & Partial<Pick<PanelRow, 'sourceChanged' | 'wrongScript' | 'text'>>

/** A translation's badge: its status key under `admin.content.translations.status` and tone (the glossary shares it). */
export function statusOf(row: StatusRow | undefined): { key: 'none' | 'pending' | 'failed' | 'stale' | 'done'; tone: Tone } {
  if (!row || (row.status === 'stale' && row.text === null)) return { key: 'none', tone: 'muted' }
  if (row.status === 'pending') return { key: 'pending', tone: 'blue' }
  if (row.status === 'failed') return { key: 'failed', tone: 'red' }
  if (row.status === 'stale' || row.sourceChanged || row.wrongScript) return { key: 'stale', tone: 'amber' }
  return { key: 'done', tone: 'green' }
}

/** `header`: above the fields (a picker of which page or section); `title` replaces the card's. */
export default function TranslationsPanel({ entity, id, title, header }: { entity: ContentEntityName; id: string; title?: string; header?: ReactNode }) {
  const t = useTranslations('admin.content.translations')
  const tk = useTranslations('admin.content.backfill.entities')
  const tc = useTranslations('admin.core')
  const toast = useActionToast()
  const run = useRunTranslation()
  const fieldName = useFieldName()
  const cardTitle = title ?? t('title')
  const [child, setChild] = useState<RelatedRecord | null>(null)
  const shownEntity = child?.entity ?? entity
  const shownId = child?.id ?? id
  const record = `${shownEntity}:${shownId}`
  const canWrite = useCanWrite(WRITE_DOMAIN[shownEntity] ?? 'settings')
  const [loaded, setLoaded] = useState<{ record: string; panel: TranslationPanel } | null>(null)
  const [related, setRelated] = useState<RelatedRecord[]>([])
  const [error, setError] = useState(false)
  const [locale, setLocale] = useState<Locale | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [replace, setReplace] = useState<{ engine: TranslationEngine; field: string } | null>(null)
  const [backfillOpen, setBackfillOpen] = useState(false)
  const wanted = useRef(record)

  const load = useCallback(async () => {
    wanted.current = record
    const res = await api<TranslationPanel>(`/api/admin/translations?entity=${shownEntity}&id=${encodeURIComponent(shownId)}`).catch(() => null)
    if (wanted.current !== record) return
    if (!res?.ok) return setError(true)
    setLoaded({ record, panel: res.data })
    if (shownEntity === entity && shownId === id) setRelated(res.data.related ?? [])
    setError(false)
  }, [record, shownEntity, shownId, entity, id])

  useEffect(() => {
    void load()
    const reload = () => void load()
    window.addEventListener(TRANSLATIONS_CHANGED, reload)
    return () => window.removeEventListener(TRANSLATIONS_CHANGED, reload)
  }, [load])
  useLiveRefresh(() => void load())

  // Another record under the same panel (the site pickers) starts from its own list.
  useEffect(() => {
    setChild(null)
    setRelated([])
  }, [entity, id])

  const panel = loaded?.record === record ? loaded.panel : null
  const pending = !!panel?.rows.some(r => r.status === 'pending')
  useEffect(() => {
    if (!pending) return
    const timer = setInterval(() => void load(), 5000)
    return () => clearInterval(timer)
  }, [pending, load])

  // i18n-keys: admin.content.backfill.entities.*
  const picker = related.length > 0 && (
    <AdminSelect
      label={t('record')}
      ariaLabel={t('record')}
      value={child ? record : ''}
      onChange={value => setChild(related.find(r => `${r.entity}:${r.id}` === value) ?? null)}
      options={[
        { value: '', label: t('thisRecord') },
        ...related.map(r => ({ value: `${r.entity}:${r.id}`, label: r.label || tk(r.entity), hint: tk(r.entity) })),
      ]}
    />
  )

  const message = (text: string) => (
    <Card title={cardTitle}>
      <div className="space-y-3">
        {header}
        {picker}
        <p className="text-sm text-foreground-muted">{text}</p>
      </div>
    </Card>
  )
  if (!panel) return message(error ? t('loadFailed') : t('loading'))
  if (!panel.locales.targets.length) return message(t('noTargets'))

  const { targets } = panel.locales
  const active = locale && targets.includes(locale) ? locale : targets[0]
  const rowOf = (field: string) => panel.rows.find(r => r.field === field && r.locale === active)
  const draftKey = (field: string) => `${record}|${field}|${active}`
  const dropDraft = (field: string) => setDrafts(d => Object.fromEntries(Object.entries(d).filter(([k]) => k !== draftKey(field))))

  async function save(field: string, text: string) {
    setBusy(`save:${field}`)
    const res = await api<{ code?: string }>('/api/admin/translations', { method: 'PUT', json: { entity: shownEntity, id: shownId, field, locale: active, text } }).catch(() => null)
    setBusy(null)
    if (!res?.ok) {
      return toast.error(res?.data?.code === 'wrong_script' ? t('wrongScript', { language: language(active) }) : (res?.data?.error ?? t('failed')))
    }
    dropDraft(field)
    toast.success(t('saved'))
    await load()
  }

  async function translate(engine: TranslationEngine, field?: string) {
    setBusy(`${engine}:${field ?? '*'}`)
    const force = !!field && !needsTranslation(rowOf(field), engine)
    await run([{ entity: shownEntity, id: shownId, engine, locale: active, ...(field ? { fields: [field] } : {}), ...(force ? { force } : {}) }])
    setBusy(null)
    if (field) dropDraft(field)
    await load()
  }

  // The owner's own words are replaced only after they say so.
  const ask = (engine: TranslationEngine, field: string) => (rowOf(field)?.origin === 'human' ? setReplace({ engine, field }) : void translate(engine, field))

  // i18n-keys: admin.content.translations.groups.*
  // i18n-keys: admin.core.siteBuilder.blocks.*
  // i18n-keys: admin.core.homepage.sections.*
  const groupName = (group: string) => {
    if (OWN_GROUPS.has(group)) return t(`groups.${group}`)
    const block = `siteBuilder.blocks.${group}.name`
    const section = `homepage.sections.${group}.label`
    return tc.has(block) ? tc(block) : tc.has(section) ? tc(section) : humanize(group)
  }
  // A page's fields sit under their block's name, once per block (the walk lists a block's texts together).
  const blockOf = (f?: { field: string; label?: FieldLabel }) =>
    shownEntity === 'site_page' && f?.label?.group ? (f.field.match(/^b\.([^.~]+)/)?.[1] ?? f.label.group) : null

  const free = outstanding(panel, active, 'free')
  const ai = outstanding(panel, active, 'ai')
  const { store } = panel
  return (
    <Card
      title={cardTitle}
      hint={panel.ai ? t('engineHint') : t('freeHint')}
      action={
        canWrite ? (
          <div className="flex flex-wrap gap-2">
            <FormButton type="button" variant="secondary" disabled={!free.fields.length || busy !== null} pending={busy === 'free:*'} pendingLabel={t('translating')} onClick={() => translate('free')}>
              {t('translateAll')}
            </FormButton>
            {panel.ai && (
              <FormButton type="button" disabled={!ai.fields.length || busy !== null} pending={busy === 'ai:*'} pendingLabel={t('translating')} onClick={() => translate('ai')}>
                {ai.costInr > 0 ? t('aiTranslateAllCost', { amount: inr(ai.costInr) }) : t('aiTranslateAll')}
              </FormButton>
            )}
          </div>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {header}
        <div className="grid gap-3 sm:grid-cols-2">
          <AdminSelect
            label={t('language')}
            ariaLabel={t('language')}
            value={active}
            onChange={value => setLocale(value as Locale)}
            options={targets.map(l => {
              const left = outstanding(panel, l, 'free').fields.length
              return { value: l, label: language(l), hint: left ? t('toTranslate', { count: left }) : t('upToDate') }
            })}
          />
          {picker}
        </div>

        {!panel.fields.length && <p className="text-sm text-foreground-muted">{t('emptySource')}</p>}
        {panel.fields.map((f, i) => {
          const row = rowOf(f.field)
          const st = statusOf(row)
          const shown = f.kind === 'html' ? stripTags(f.source) : f.source
          const key = draftKey(f.field)
          const value = drafts[key] ?? row?.text ?? ''
          const dirty = key in drafts && drafts[key] !== (row?.text ?? '')
          const label = fieldName(f.field, f.label)
          const block = blockOf(f)
          const newGroup = !!block && block !== blockOf(panel.fields[i - 1])
          const cost = panel.price[f.field] ?? 0
          return (
            <div key={f.field} role="group" aria-label={label} className="space-y-2 border-t border-border-default pt-4">
              {newGroup && f.label?.group && <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{groupName(f.label.group)}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-foreground">{label}</span>
                <span className="flex items-center gap-2" title={row?.lastError ?? undefined}>
                  {row?.text && <span className="text-xs text-foreground-muted">{t(`by.${row.origin === 'human' ? 'human' : row.engine === 'free' ? 'free' : 'ai'}`)}</span>}
                  <Badge tone={st.tone}>{t(`status.${st.key}`)}</Badge>
                </span>
              </div>
              <p className="line-clamp-3 text-xs text-foreground-muted" title={shown}>
                <span className="font-medium">{t('source')}: </span>
                {shown || t('emptySource')}
              </p>
              <TextArea
                aria-label={`${label} (${language(active)})`}
                placeholder={t('placeholder')}
                rows={f.kind === 'short' ? 2 : 5}
                readOnly={!canWrite}
                value={value}
                onChange={e => setDrafts(d => ({ ...d, [key]: e.target.value }))}
              />
              {row?.sourceChanged && row.origin === 'human' && <p className="text-xs text-amber-700 dark:text-amber-400">{t('reviewHint')}</p>}
              {row?.wrongScript && <p className="text-xs text-amber-700 dark:text-amber-400">{t('scriptHint')}</p>}
              {canWrite && (
                <div className="flex flex-wrap gap-2">
                  <FormButton type="button" disabled={!dirty || busy !== null} pending={busy === `save:${f.field}`} pendingLabel={t('saving')} onClick={() => save(f.field, value)}>
                    {t('save')}
                  </FormButton>
                  <FormButton type="button" variant="secondary" disabled={!f.source || busy !== null} pending={busy === `free:${f.field}`} pendingLabel={t('translating')} onClick={() => ask('free', f.field)}>
                    {t('translate')}
                  </FormButton>
                  {panel.ai && (
                    <FormButton type="button" variant="secondary" disabled={!f.source || busy !== null} pending={busy === `ai:${f.field}`} pendingLabel={t('translating')} onClick={() => ask('ai', f.field)}>
                      {cost > 0 ? t('aiTranslateCost', { amount: inr(cost) }) : t('aiTranslate')}
                    </FormButton>
                  )}
                </div>
              )}
            </div>
          )
        })}

        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border-default pt-3 text-xs text-foreground-muted">
          <span>{t('footer.pending', { count: store.pending })}</span>
          <span>{t('footer.failed', { count: store.failed })}</span>
          <span>{t('footer.spend', { amount: inr(store.monthInr) })}</span>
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
      <ConfirmDialog
        open={!!replace}
        title={t('replaceTitle')}
        message={t('replaceMessage')}
        confirmLabel={t('replaceConfirm')}
        onClose={yes => {
          const asked = replace
          setReplace(null)
          if (yes && asked) void translate(asked.engine, asked.field)
        }}
      />
    </Card>
  )
}
