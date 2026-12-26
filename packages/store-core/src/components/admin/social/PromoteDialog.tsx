'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { numStr } from '@/components/admin/kit/format'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { Dialog, FormButton, FormField, NumberInput, SegmentedControl, TextInput } from '@/components/admin/kit'
import { api } from '@/components/admin/channels/ui'
import { useToast } from '@/contexts/ToastContext'
import { CTA_LABELS, CTA_TYPES } from '@/lib/meta-ads/creative-spec'
import { MIN_DAILY } from '@/lib/meta-ads/campaign-spec'
import type { Post } from './shared'
import { label } from './shared'

const BASE = '/api/admin/social-posts'
const DAY = 86_400_000
type Objective = 'OUTCOME_ENGAGEMENT' | 'OUTCOME_TRAFFIC'
type Gender = 'all' | 'male' | 'female'

interface Boot {
  eligible: boolean
  reason: string | null
  currency: string
  adAccountId: string
  defaultLocation: { key: string; name: string; type: string; countryCode?: string | null }
  writeMode: 'live' | 'validate'
}

/** Promote one published Facebook or Instagram post: check with Meta, then create the paused campaign. */
export default function PromoteDialog({ post, onClose, onDone }: { post: Post; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('admin.marketing')
  const storeCurrency = useStoreConfig().region?.currency ?? DEFAULT_CURRENCY
  const { showToast } = useToast()
  const [boot, setBoot] = useState<Boot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [objective, setObjective] = useState<Objective>('OUTCOME_ENGAGEMENT')
  const [link, setLink] = useState(post.link_url ?? '')
  const [cta, setCta] = useState('LEARN_MORE')
  const [ageMin, setAgeMin] = useState('18')
  const [ageMax, setAgeMax] = useState('65')
  const [gender, setGender] = useState<Gender>('all')
  const [budget, setBudget] = useState(String(MIN_DAILY))
  const [mode, setMode] = useState<'days' | 'end'>('days')
  const [days, setDays] = useState('7')
  const [endDate, setEndDate] = useState('')
  const [busy, setBusy] = useState<'preview' | 'create' | null>(null)
  const [checked, setChecked] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<Boot>(`${BASE}/${post.id}/promote`).then(r => {
      if (r?.ok) setBoot(r.data)
      else setLoadError(r?.data?.error || t('socialPosts.promote.loadFailed'))
    })
  }, [post.id, t])

  const amount = Number(budget) || 0
  const length = mode === 'days' ? Math.max(0, Math.floor(Number(days) || 0)) : endDate ? Math.max(1, Math.ceil((new Date(`${endDate}T23:59:59`).getTime() - Date.now()) / DAY)) : 0
  const total = amount * length
  const money = (v: number) => `${boot?.currency ?? storeCurrency} ${numStr(v, storeCurrency)}`
  const dirty = () => setChecked(false)
  const invalid = amount < MIN_DAILY || !length || (objective === 'OUTCOME_TRAFFIC' && !/^https:\/\//i.test(link.trim()))

  function spec() {
    const end = mode === 'days' ? new Date(Date.now() + length * DAY) : new Date(`${endDate}T23:59:59`)
    return {
      name: `${t('socialPosts.promote.namePrefix')}: ${(post.caption || post.title || label(post.platform)).replace(/\s+/g, ' ').slice(0, 60)}`,
      objective,
      budget: { level: 'adset', type: 'daily', amount },
      schedule: { start: null, end: end.toISOString() },
      audience: {
        locations: [boot!.defaultLocation],
        ageMin: Number(ageMin) || 18,
        ageMax: Number(ageMax) || 65,
        gender,
        advantage: false,
      },
      placements: { automatic: true, platforms: [] },
      creative: objective === 'OUTCOME_TRAFFIC' ? { kind: 'post', cta, link: link.trim() } : { kind: 'post' },
    }
  }

  async function run(preview: boolean) {
    setBusy(preview ? 'preview' : 'create')
    setError(null)
    const r = await api<any>(`${BASE}/${post.id}/promote`, { method: 'POST', json: { spec: spec(), preview } })
    setBusy(null)
    const d = r?.data ?? {}
    if (!r?.ok) {
      setChecked(false)
      setProblems(Array.isArray(d.problems) ? d.problems : [])
      return setError(d.error || (d.problems?.length ? null : t('socialPosts.promote.failed')))
    }
    setProblems([])
    if (preview) return setChecked(true)
    showToast(boot?.writeMode === 'validate' ? t('socialPosts.promote.validated') : t('socialPosts.promote.created'), 'success')
    onDone()
    onClose()
  }

  const blocked = boot && !boot.eligible
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t('socialPosts.promote.title', { platform: label(post.platform) })}
      description={t('socialPosts.promote.description')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {t('socialPosts.promote.close')}
          </FormButton>
          <FormButton type="button" variant="secondary" disabled={!boot || !!blocked || invalid} pending={busy === 'preview'} pendingLabel={t('socialPosts.promote.checking')} onClick={() => run(true)}>
            {t('socialPosts.promote.preview')}
          </FormButton>
          <FormButton type="button" disabled={!boot || !!blocked || invalid || !checked} pending={busy === 'create'} pendingLabel={t('socialPosts.promote.creating')} onClick={() => run(false)}>
            {t('socialPosts.promote.create')}
          </FormButton>
        </>
      }
    >
      {loadError ? (
        <p className="text-sm text-red-500">{loadError}</p>
      ) : !boot ? (
        <p className="text-sm text-foreground-muted">{t('socialPosts.promote.loading')}</p>
      ) : (
        <div className="space-y-4" onChange={dirty}>
          {blocked && <p className="rounded-lg border border-red-500/40 bg-red-500/5 px-3 py-2 text-sm">{boot.reason || t('socialPosts.promote.notEligible')}</p>}
          <FormField label={t('socialPosts.promote.objective')}>
            <SegmentedControl<Objective>
              ariaLabel={t('socialPosts.promote.objective')}
              value={objective}
              onChange={v => {
                setObjective(v)
                dirty()
              }}
              options={[
                { value: 'OUTCOME_ENGAGEMENT', label: t('socialPosts.promote.engagement') },
                { value: 'OUTCOME_TRAFFIC', label: t('socialPosts.promote.traffic') },
              ]}
            />
          </FormField>
          {objective === 'OUTCOME_TRAFFIC' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label={t('socialPosts.promote.link')} htmlFor="promote-link">
                <TextInput id="promote-link" value={link} onChange={e => setLink(e.target.value)} placeholder="https://" />
              </FormField>
              <FormField label={t('socialPosts.promote.cta')}>
                <AdminSelect ariaLabel={t('socialPosts.promote.cta')} value={cta} onChange={v => { setCta(v); dirty() }} options={CTA_TYPES.map(c => ({ value: c, label: CTA_LABELS[c] }))} />
              </FormField>
            </div>
          )}
          <FormField label={t('socialPosts.promote.audience')} hint={`${boot.defaultLocation.name}`}>
            <div className="grid grid-cols-3 gap-2">
              <NumberInput aria-label={t('socialPosts.promote.ageMin')} min={18} max={65} value={ageMin} onChange={e => setAgeMin(e.target.value)} />
              <NumberInput aria-label={t('socialPosts.promote.ageMax')} min={18} max={65} value={ageMax} onChange={e => setAgeMax(e.target.value)} />
              <AdminSelect
                ariaLabel={t('socialPosts.promote.gender')}
                value={gender}
                onChange={v => { setGender(v as Gender); dirty() }}
                options={[
                  { value: 'all', label: t('socialPosts.promote.genderAll') },
                  { value: 'male', label: t('socialPosts.promote.genderMale') },
                  { value: 'female', label: t('socialPosts.promote.genderFemale') },
                ]}
              />
            </div>
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('socialPosts.promote.dailyBudget', { currency: boot.currency })} htmlFor="promote-budget" hint={t('socialPosts.promote.minBudget', { min: MIN_DAILY })}>
              <NumberInput id="promote-budget" min={MIN_DAILY} value={budget} onChange={e => setBudget(e.target.value)} />
            </FormField>
            <FormField label={t('socialPosts.promote.duration')}>
              <div className="space-y-2">
                <SegmentedControl<'days' | 'end'>
                  ariaLabel={t('socialPosts.promote.duration')}
                  value={mode}
                  onChange={v => { setMode(v); dirty() }}
                  options={[
                    { value: 'days', label: t('socialPosts.promote.days') },
                    { value: 'end', label: t('socialPosts.promote.endDate') },
                  ]}
                />
                {mode === 'days' ? (
                  <NumberInput aria-label={t('socialPosts.promote.days')} min={1} max={90} value={days} onChange={e => setDays(e.target.value)} />
                ) : (
                  <DatePicker aria-label={t('socialPosts.promote.endDate')} className="w-full" value={endDate} min={new Date().toISOString().slice(0, 10)} onChange={v => { setEndDate(v ?? ''); dirty() }} />
                )}
              </div>
            </FormField>
          </div>
          <p className="rounded-lg bg-surface-secondary px-3 py-2 text-sm" data-testid="promote-total">
            {t('socialPosts.promote.total', { budget: money(amount), days: length, total: money(total) })} {t('socialPosts.promote.startsPaused')}
          </p>
          {boot.writeMode === 'validate' && <p className="text-xs text-foreground-muted">{t('socialPosts.promote.validateOnly')}</p>}
          {checked && <p className="text-sm text-green-600 dark:text-green-400">{t('socialPosts.promote.checked')}</p>}
          {problems.length > 0 && (
            <ul className="list-disc space-y-1 ps-5 text-sm text-red-500">
              {problems.map(p => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {error && <p className="text-sm text-red-500 break-words">{error}</p>}
        </div>
      )}
    </Dialog>
  )
}
