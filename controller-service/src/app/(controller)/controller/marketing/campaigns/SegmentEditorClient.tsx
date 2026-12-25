'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Sparkles, Trash2 } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Card, ErrorState, FormButton, FormField, FormSkeleton, Kpi, TextArea, TextInput, api, count } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { AudienceStats, FieldCatalog } from '@controller/lib/ecom-campaigns/segments'
import type { Rules, Segment } from '@controller/lib/ecom-campaigns/types'
import RuleEditor from './_components/RuleEditor'
import { API, HOME, useLoad } from './_components/shared'

interface Form {
  name: string
  description: string
  dataset_ids: string[]
  rules: Rules
}

// i18n-keys: controller.marketing.campaigns.consent.*
export default function SegmentEditorClient({ id }: { id?: string }) {
  const t = useTranslations('controller.marketing')
  const router = useRouter()
  const { showToast, showConfirm } = useToast()
  const canWrite = useCanWrite('marketing')
  const existing = useLoad<{ segment: Segment }>(id ? `${API}/segments/${id}` : null)
  const [form, setForm] = useState<Form | null>(id ? null : { name: '', description: '', dataset_ids: [], rules: { match: 'all', conditions: [] } })
  const catalog = useLoad<{ catalog: FieldCatalog }>(form ? `${API}/segments?datasets=${form.dataset_ids.join(',')}` : null)
  const [stats, setStats] = useState<AudienceStats | null>(null)
  const [statsError, setStatsError] = useState<string | null>(null)
  const [prompt, setPrompt] = useState('')
  const [explain, setExplain] = useState<string | null>(null)
  const [busy, setBusy] = useState<'ai' | 'save' | null>(null)

  useEffect(() => {
    if (existing.data?.segment && !form) {
      const s = existing.data.segment
      setForm({ name: s.name, description: s.description ?? '', dataset_ids: s.dataset_ids, rules: s.rules })
    }
  }, [existing.data, form])

  const key = form ? JSON.stringify([form.dataset_ids, form.rules]) : ''
  useEffect(() => {
    if (!form) return
    const timer = setTimeout(async () => {
      const qs = new URLSearchParams({ datasets: form.dataset_ids.join(','), rules: JSON.stringify(form.rules) })
      const r = await api<{ stats: AudienceStats }>(`${API}/segments/preview?${qs}`)
      if (r.ok) {
        setStats(r.data.stats)
        setStatsError(null)
      } else setStatsError(r.data.error || t('campaigns.common.failed'))
    }, 400)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (id && existing.error) return <ErrorState body={existing.error} />
  if (!form) return <FormSkeleton sections={2} />
  const patch = (p: Partial<Form>) => setForm(f => (f ? { ...f, ...p } : f))
  const datasets = catalog.data?.catalog.datasets ?? []
  const readOnly = !canWrite

  async function suggest() {
    setBusy('ai')
    const r = await api(`${API}/ai`, { method: 'POST', json: { task: 'audience', prompt, dataset_ids: form!.dataset_ids } })
    setBusy(null)
    if (!r.ok) return showToast(r.data.error || t('campaigns.ai.failed'), 'error')
    const res = r.data.result as { name: string; rules: Rules; explanation: string }
    patch({ rules: res.rules, name: form!.name || res.name })
    setExplain(res.explanation)
  }

  async function save() {
    setBusy('save')
    const r = await api<{ segment: Segment }>(id ? `${API}/segments/${id}` : `${API}/segments`, { method: id ? 'PATCH' : 'POST', json: form })
    setBusy(null)
    if (!r.ok) return showToast(r.data.error || t('campaigns.common.failed'), 'error')
    showToast(t('campaigns.segments.saved'), 'success')
    if (!id) router.push(`${HOME}/segments/${r.data.segment.id}`)
  }

  async function remove() {
    const ok = await showConfirm({ title: t('campaigns.segments.deleteTitle'), message: t('campaigns.segments.deleteBody', { name: form!.name }), confirmText: t('campaigns.segments.delete'), type: 'danger' })
    if (!ok) return
    const r = await api(`${API}/segments/${id}`, { method: 'DELETE' })
    if (r.ok) router.push(`${HOME}?tab=segments`)
    else showToast(r.data.error || t('campaigns.common.failed'), 'error')
  }

  const toggle = (ds: string) => patch({ dataset_ids: form.dataset_ids.includes(ds) ? form.dataset_ids.filter(x => x !== ds) : [...form.dataset_ids, ds] })

  return (
    <div className="space-y-4">
      <Card title={t('campaigns.segments.basics')}>
        <div className="grid gap-4 md:grid-cols-2">
          <FormField label={t('campaigns.segments.name')} required>
            <TextInput value={form.name} disabled={readOnly} onChange={e => patch({ name: e.target.value })} />
          </FormField>
          <FormField label={t('campaigns.segments.description')}>
            <TextInput value={form.description} disabled={readOnly} onChange={e => patch({ description: e.target.value })} />
          </FormField>
        </div>
        <div className="mt-4">
          <p className="mb-1.5 text-sm font-medium text-foreground">{t('campaigns.segments.datasets')}</p>
          <p className="mb-2 text-xs text-foreground-muted">{t('campaigns.segments.datasetsHint')}</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('campaigns.segments.datasets')}>
            {datasets.map(d => {
              const on = form.dataset_ids.includes(d.id)
              return (
                <button key={d.id} type="button" aria-pressed={on} disabled={readOnly} onClick={() => toggle(d.id)} className={`rounded-full border px-3 py-1 text-xs max-md:min-h-11 ${on ? 'border-accent-500 bg-accent-500/10 text-accent-600' : 'border-border-default text-foreground-muted hover:text-foreground'}`}>
                  {d.name} · {count(d.row_count)}
                </button>
              )
            })}
            {!datasets.length && <span className="text-xs text-foreground-muted">{t('campaigns.segments.noDatasets')}</span>}
          </div>
        </div>
      </Card>

      {canWrite && (
        <Card title={t('campaigns.ai.audienceTitle')} hint={t('campaigns.ai.audienceHint')}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <TextArea rows={2} value={prompt} aria-label={t('campaigns.ai.audienceTitle')} placeholder={t('campaigns.ai.audiencePrompt')} onChange={e => setPrompt(e.target.value)} />
            </div>
            <FormButton type="button" variant="secondary" icon={Sparkles} pending={busy === 'ai'} disabled={!prompt.trim()} onClick={suggest}>
              {t('campaigns.ai.suggestRules')}
            </FormButton>
          </div>
          {explain && <p className="mt-2 text-xs text-foreground-muted">{explain}</p>}
        </Card>
      )}

      <Card title={t('campaigns.segments.conditions')}>
        <RuleEditor rules={form.rules} catalog={catalog.data?.catalog ?? null} onChange={rules => patch({ rules })} disabled={readOnly} />
      </Card>

      <Card title={t('campaigns.segments.audience')} hint={t('campaigns.segments.audienceHint')}>
        {statsError ? (
          <p className="text-sm text-amber-600">{statsError}</p>
        ) : stats ? (
          <div className="space-y-3">
            <WidgetArea area="console.marketing.campaigns.segment.kpis" title={t('campaigns.segments.audience')}>
              <Kpi key="contacts" label={t('campaigns.segments.contacts')} value={count(stats.total)} />
              <Kpi key="with_email" label={t('campaigns.segments.withEmail')} value={count(stats.email)} />
              <Kpi key="with_phone" label={t('campaigns.segments.withPhone')} value={count(stats.phone)} />
              <Kpi key="opted_in" label={t('campaigns.consent.opted_in')} value={count(stats.opted_in)} />
              <Kpi key="excluded" label={t('campaigns.segments.excluded')} value={count(stats.opted_out + stats.suppressed)} sub={t('campaigns.segments.excludedSub', { out: stats.opted_out, suppressed: stats.suppressed })} />
            </WidgetArea>
            {stats.sample.length > 0 && (
              <ul className="divide-y divide-border-default/60 text-sm">
                {stats.sample.slice(0, 8).map(c => (
                  <li key={c.id} className="flex flex-wrap gap-x-3 py-1.5">
                    <span className="text-foreground">{c.name || '-'}</span>
                    <span className="font-mono text-xs text-foreground-muted">{c.email || c.phone}</span>
                    {c.company && <span className="text-xs text-foreground-muted">{c.company}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="text-sm text-foreground-muted">{t('campaigns.common.loading')}</p>
        )}
      </Card>

      {canWrite && (
        <div className="flex flex-wrap justify-end gap-2">
          {id && <FormButton type="button" variant="secondary" icon={Trash2} onClick={remove}>{t('campaigns.segments.delete')}</FormButton>}
          <FormButton type="button" variant="secondary" onClick={() => router.push(`${HOME}?tab=segments`)}>{t('campaigns.common.cancel')}</FormButton>
          <FormButton type="button" pending={busy === 'save'} disabled={!form.name.trim()} onClick={save}>{t('campaigns.segments.save')}</FormButton>
        </div>
      )}
    </div>
  )
}
