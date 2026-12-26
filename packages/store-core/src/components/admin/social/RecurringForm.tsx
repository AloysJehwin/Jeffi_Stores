'use client'

import { useCallback, useMemo, useState } from 'react'
import { Trash2, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { DEFAULT_LOCALE, LOCALE_INFO, TIME_ZONE, createFormatters, storeLocaleChoices, type Locale } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import DatePicker from '@/components/ui/DatePicker'
import AdminSelect from '@/components/admin/AdminSelect'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import ImageUrlInput from '@/components/admin/ImageUrlInput'
import { NumberInput, SegmentedControl, useActionToast } from '@/components/admin/kit'
import { useStoreDay } from '@/components/admin/kit/period'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Badge, Banner, Section, api, btnGhost, btnPrimary, inputCls } from '@/components/admin/channels/ui'
import { upcomingRuns, type Cadence } from '@/lib/social/recurring-schedule'
import type { RecurringInput, RecurringPost, Subject } from '@/lib/social/recurring'
import ServicePicker from './ServicePicker'
import { useSocialSurface } from './surface-context'
import { PLATFORMS, PLATFORM_LABEL, PLATFORM_NETWORK, type NetworkInfo, type Platform, type Template } from './shared'

// The recurring post editor, inline above the list: schedule, networks, what each run posts, approval.

const lbl = 'block text-xs font-medium text-foreground-secondary mb-1'
const ZONES = [TIME_ZONE, 'UTC', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney']
const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'))
const MINUTES = ['00', '15', '30', '45']
export const DAY_KEY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

type Mode = RecurringInput['contentMode']
type Item = NonNullable<RecurringInput['content']['items']>[number]

/** A run time in the rule's time zone, with its weekday: rules are set by weekdays. */
export function useFmt(tz?: string) {
  const locale = useLocale()
  const country = useStoreConfig().region?.country
  return useCallback(
    (iso: string | null) => {
      if (!iso) return '-'
      const f = createFormatters(locale, { timeZone: tz, country })
      return `${f.date(iso, { weekday: 'short' })}, ${f.date(iso, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}`
    },
    [locale, tz, country]
  )
}

export default function RecurringForm({
  initial,
  networks,
  templates,
  canApprove,
  goAccounts,
  onDone,
}: {
  initial: RecurringPost | null
  networks: NetworkInfo[] | null
  templates: Template[]
  canApprove: boolean
  goAccounts: () => void
  onDone: (saved: boolean) => void
}) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const surface = useSocialSurface()
  const ecom = surface.kind === 'ecom'
  const services = surface.kind === 'ecom' ? surface.services : []
  const canWrite = useCanWrite('social')
  const toast = useActionToast()
  const browserZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])

  const [name, setName] = useState(initial?.name ?? '')
  const [cadence, setCadence] = useState<Cadence>(initial?.cadence ?? 'daily')
  const [weekdays, setWeekdays] = useState<number[]>(initial?.weekdays ?? [1, 3, 5])
  const [monthDay, setMonthDay] = useState(initial?.monthDay ?? 1)
  const [time, setTime] = useState(initial?.timeOfDay ?? '10:00')
  const region = useStoreConfig().region
  const storeZone = region?.timeZone ?? TIME_ZONE
  const [zone, setZone] = useState(initial?.timeZone ?? storeZone)
  const { today } = useStoreDay()
  const [startDate, setStartDate] = useState(initial?.startDate ?? today)
  const [ends, setEnds] = useState<'never' | 'date' | 'count'>(initial?.endDate ? 'date' : initial?.maxRuns ? 'count' : 'never')
  const [endDate, setEndDate] = useState(initial?.endDate ?? '')
  const [maxRuns, setMaxRuns] = useState(String(initial?.maxRuns ?? 10))
  const [platforms, setPlatforms] = useState<Platform[]>((initial?.platforms as Platform[]) ?? [])
  const [mode, setMode] = useState<Mode>(initial?.contentMode ?? 'same')
  const c = initial?.content
  const [caption, setCaption] = useState(c?.post?.caption ?? '')
  const [hashtags, setHashtags] = useState(c?.post?.hashtags ?? '')
  const [postImage, setPostImage] = useState(c?.post?.imageUrl ?? '')
  const [postLink, setPostLink] = useState(c?.post?.linkUrl ?? '')
  const [items, setItems] = useState<Item[]>(c?.items ?? [])
  const [draftItem, setDraftItem] = useState('')
  const [brief, setBrief] = useState(c?.brief ?? '')
  const [subject, setSubject] = useState<Subject>(c?.subject ?? { kind: ecom ? 'service' : 'any' })
  const [subjectText, setSubjectText] = useState(c?.subject?.label ?? '')
  const [language, setLanguage] = useState<Locale>(c?.language ?? DEFAULT_LOCALE)
  const [sharedImage, setSharedImage] = useState(c?.imageUrl ?? '')
  const [sharedLink, setSharedLink] = useState(c?.linkUrl ?? '')
  const [requireApproval, setRequireApproval] = useState(initial?.requireApproval ?? false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const connected = (p: Platform) => networks?.find(n => n.network === PLATFORM_NETWORK[p])?.status === 'connected'
  const zones = useMemo(() => Array.from(new Set([zone, browserZone, ...ZONES].filter(Boolean))), [zone, browserZone])
  const [hh, mm] = time.split(':')

  const schedule = { cadence, weekdays, monthDay, timeOfDay: time, timeZone: zone, startDate, endDate: ends === 'date' ? endDate || null : null }
  const runsLeft = ends === 'count' ? Math.max(0, Number(maxRuns) - (initial?.runsCount ?? 0)) : null
  const preview = useMemo(() => {
    try {
      return upcomingRuns(schedule, new Date(), 5, runsLeft).map(d => d.toISOString())
    } catch {
      return []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cadence, weekdays, monthDay, time, zone, startDate, ends, endDate, runsLeft])
  const fmt = useFmt(zone)

  function body(): RecurringInput {
    const n = (s: string) => s.trim() || null
    return {
      name: name.trim(),
      cadence,
      weekdays: cadence === 'weekly' ? weekdays : null,
      monthDay: cadence === 'monthly' ? monthDay : null,
      timeOfDay: time,
      timeZone: zone,
      startDate,
      endDate: ends === 'date' ? endDate || null : null,
      maxRuns: ends === 'count' ? Number(maxRuns) || null : null,
      platforms,
      contentMode: mode,
      content: {
        post: mode === 'same' ? { caption: n(caption), hashtags: n(hashtags), imageUrl: n(postImage), linkUrl: n(postLink) } : null,
        items: mode === 'rotate' ? items : null,
        brief: mode === 'ai' ? n(brief) : null,
        subject: mode === 'ai' ? subject : null,
        language: mode === 'ai' && language !== DEFAULT_LOCALE ? language : null,
        imageUrl: mode !== 'same' ? n(sharedImage) : null,
        linkUrl: mode !== 'same' ? n(sharedLink) : null,
      },
      requireApproval,
    }
  }

  async function save() {
    setSaving(true)
    setError(null)
    const r = initial
      ? await api(`/api/admin/social/recurring/${initial.id}`, { method: 'PATCH', json: body() })
      : await api('/api/admin/social/recurring', { method: 'POST', json: body() })
    setSaving(false)
    if (!r.ok) return setError(r.data.error || t('socialPosts.recurring.saveFailed'))
    toast.result({ ok: true, text: t('socialPosts.recurring.saved') })
    onDone(true)
  }

  const problems: string[] = []
  if (!name.trim()) problems.push(t('socialPosts.recurring.problems.name'))
  if (!platforms.length) problems.push(t('socialPosts.composer.problems.noNetwork'))
  if (cadence === 'weekly' && !weekdays.length) problems.push(t('socialPosts.recurring.errors.weekdays'))
  if (ends === 'date' && !endDate) problems.push(t('socialPosts.recurring.problems.endDate'))
  if (mode === 'same' && !caption.trim() && !postImage.trim()) problems.push(t('socialPosts.recurring.errors.post'))
  if (mode === 'rotate' && !items.length) problems.push(t('socialPosts.recurring.errors.items'))

  const itemLabel = (it: Item) => ('templateId' in it ? (templates.find(x => x.id === it.templateId)?.name ?? it.label ?? t('socialPosts.recurring.libraryItem')) : (it.post.caption ?? '').slice(0, 80))
  const pickService = (id: string) => services.find(s => s.id === id)

  // Ecom posts link to an ecom.jeffistores.in page: the picker fills the link.
  const serviceLink = (set: (v: string) => void) =>
    ecom ? (
      <div>
        <label className={lbl}>{t('socialPosts.recurring.linkService')}</label>
        <ServicePicker services={services} value="" onChange={id => set(pickService(id)?.url ?? '')} />
      </div>
    ) : null

  if (!canWrite) return null

  return (
    <Section
      title={initial ? t('socialPosts.recurring.editTitle') : t('socialPosts.recurring.newTitle')}
      action={<IconButton icon={X} label={tc('actions.cancel')} onClick={() => onDone(false)} />}
    >
      <div className="space-y-4">
        <div>
          <label className={lbl} htmlFor="recurring-name">{t('socialPosts.recurring.name')}</label>
          <input id="recurring-name" className={inputCls} value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder={t('socialPosts.recurring.namePlaceholder')} />
        </div>

        <div className="space-y-3">
          <p className="text-sm font-medium">{t('socialPosts.recurring.schedule')}</p>
          <SegmentedControl<Cadence>
            ariaLabel={t('socialPosts.recurring.cadence')}
            value={cadence}
            onChange={setCadence}
            // i18n-keys: admin.marketing.socialPosts.recurring.cadences.*
            options={(['daily', 'weekly', 'monthly'] as Cadence[]).map(v => ({ value: v, label: t(`socialPosts.recurring.cadences.${v}`) }))}
          />
          {cadence === 'weekly' && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('socialPosts.recurring.weekdays')}>
              {[1, 2, 3, 4, 5, 6, 0].map(d => {
                const on = weekdays.includes(d)
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setWeekdays(w => (on ? w.filter(x => x !== d) : [...w, d]))}
                    className={`h-control min-w-11 rounded-lg border px-2 text-xs font-medium ${on ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default text-foreground-muted hover:bg-surface-secondary'}`}
                  >
                    {t(`socialPosts.weekdays.${DAY_KEY[d]}`)}
                  </button>
                )
              })}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {cadence === 'monthly' && (
              <div>
                <label className={lbl}>{t('socialPosts.recurring.monthDay')}</label>
                <AdminSelect sm value={String(monthDay)} options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} onChange={v => setMonthDay(Number(v))} />
              </div>
            )}
            <div>
              <label className={lbl}>{t('socialPosts.recurring.time')}</label>
              <div className="flex gap-2">
                <AdminSelect sm ariaLabel={t('socialPosts.recurring.hour')} value={hh} options={HOURS.map(h => ({ value: h, label: h }))} onChange={v => setTime(`${v}:${mm}`)} />
                <AdminSelect
                  sm
                  ariaLabel={t('socialPosts.recurring.minute')}
                  value={mm}
                  options={Array.from(new Set([...MINUTES, mm])).sort().map(m => ({ value: m, label: m }))}
                  onChange={v => setTime(`${hh}:${v}`)}
                />
              </div>
            </div>
            <div>
              <label className={lbl}>{t('socialPosts.recurring.timeZone')}</label>
              <AdminSelect sm value={zone} options={zones.map(z => ({ value: z, label: z }))} onChange={setZone} />
            </div>
            <div>
              <label className={lbl}>{t('socialPosts.recurring.startDate')}</label>
              <DatePicker size="sm" value={startDate} onChange={setStartDate} aria-label={t('socialPosts.recurring.startDate')} />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className={lbl}>{t('socialPosts.recurring.ends')}</label>
              <SegmentedControl<'never' | 'date' | 'count'>
                ariaLabel={t('socialPosts.recurring.ends')}
                value={ends}
                onChange={setEnds}
                // i18n-keys: admin.marketing.socialPosts.recurring.endsOptions.*
                options={(['never', 'date', 'count'] as const).map(v => ({ value: v, label: t(`socialPosts.recurring.endsOptions.${v}`) }))}
              />
            </div>
            {ends === 'date' && <DatePicker size="sm" value={endDate} min={startDate} onChange={setEndDate} aria-label={t('socialPosts.recurring.endDate')} className="w-44" />}
            {ends === 'count' && (
              <NumberInput min={1} max={10000} className="w-28" value={maxRuns} onChange={e => setMaxRuns(e.target.value)} aria-label={t('socialPosts.recurring.maxRuns')} />
            )}
          </div>
          <div className="rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-xs">
            <p className="font-medium mb-1">{t('socialPosts.recurring.preview')}</p>
            {preview.length ? (
              <p className="text-foreground-muted">{preview.map(fmt).join(' · ')}</p>
            ) : (
              <p className="text-foreground-muted">{t('socialPosts.recurring.noUpcoming')}</p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">{t('socialPosts.composer.networks')}</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {PLATFORMS.map(p => {
              const on = connected(p)
              const checked = platforms.includes(p)
              return (
                <label
                  key={p}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${checked ? 'border-accent-500 bg-accent-500/5' : 'border-border-default'} ${on || checked ? 'cursor-pointer' : 'opacity-50'}`}
                >
                  <input type="checkbox" disabled={!on && !checked} checked={checked} onChange={() => setPlatforms(ps => (checked ? ps.filter(x => x !== p) : [...ps, p]))} />
                  <span className="min-w-0 flex-1">{PLATFORM_LABEL[p]}</span>
                  {!on && (
                    <button type="button" onClick={goAccounts} className="text-xs text-accent-500 hover:underline">
                      {t('socialPosts.accounts.connect')}
                    </button>
                  )}
                </label>
              )
            })}
          </div>
        </div>

        <div className="space-y-3">
          <p className="text-sm font-medium">{t('socialPosts.recurring.content')}</p>
          <SegmentedControl<Mode>
            ariaLabel={t('socialPosts.recurring.content')}
            value={mode}
            onChange={setMode}
            options={(['same', 'rotate', 'ai'] as Mode[]).map(v => ({ value: v, label: t(`socialPosts.recurring.mode.${v}`) }))}
          />
          {/* i18n-keys: admin.marketing.socialPosts.recurring.modeHint.* */}
          <p className="text-xs text-foreground-muted">{t(`socialPosts.recurring.modeHint.${mode}`)}</p>

          {mode === 'same' && (
            <div className="space-y-3">
              <div>
                <label className={lbl}>{t('socialPosts.post.caption')}</label>
                <AIEnrichButton
                  fieldLabel="Social media caption"
                  value={caption}
                  onChange={setCaption}
                  scope="social:write"
                  context={`A post repeated on a schedule. Networks: ${platforms.map(p => PLATFORM_LABEL[p]).join(', ') || 'social media'}.`}
                  multiline
                >
                  <textarea rows={4} className={`${inputCls} resize-y pe-8`} value={caption} onChange={e => setCaption(e.target.value)} />
                </AIEnrichButton>
              </div>
              <div>
                <label className={lbl}>{t('socialPosts.post.hashtags')}</label>
                <input className={inputCls} value={hashtags} onChange={e => setHashtags(e.target.value)} />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={lbl}>{t('socialPosts.post.imageUrl')}</label>
                  <ImageUrlInput
                    value={postImage}
                    onChange={setPostImage}
                    className={inputCls}
                    placeholder={t('socialPosts.composer.urlOrUpload')}
                    gallery={ecom ? false : undefined}
                    ai={{ feature: 'social_image', saveToGallery: ecom ? false : undefined, defaultPrompt: caption.slice(0, 160), size: ['square', 'portrait', 'landscape', 'story'] }}
                  />
                </div>
                <div>
                  <label className={lbl}>{t('socialPosts.post.link')}</label>
                  <input
                    className={inputCls}
                    value={postLink}
                    onChange={e => setPostLink(e.target.value)}
                    // i18n-ignore
                    placeholder="https://..."
                  />
                </div>
                {serviceLink(setPostLink)}
              </div>
            </div>
          )}

          {mode === 'rotate' && (
            <div className="space-y-3">
              {items.length > 0 && (
                <ol className="space-y-1.5">
                  {items.map((it, i) => (
                    <li key={i} className="flex items-start gap-2 rounded-lg border border-border-default px-3 py-2 text-sm">
                      <span className="tabular-nums text-foreground-muted">{i + 1}.</span>
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                        {'templateId' in it && <Badge tone="muted">{t('socialPosts.recurring.libraryItem')}</Badge>} {itemLabel(it)}
                      </span>
                      <IconButton icon={Trash2} label={tc('actions.delete')} onClick={() => setItems(xs => xs.filter((_, j) => j !== i))} />
                    </li>
                  ))}
                </ol>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={lbl}>{t('socialPosts.recurring.addTemplate')}</label>
                  <AdminSelect
                    sm
                    value=""
                    placeholder={templates.length ? t('socialPosts.composer.fillFromTemplate') : t('socialPosts.composer.noTemplates')}
                    disabled={!templates.length}
                    options={templates.map(tpl => ({ value: tpl.id, label: tpl.name }))}
                    onChange={id => setItems(xs => [...xs, { templateId: id, label: templates.find(x => x.id === id)?.name ?? null }])}
                  />
                </div>
                <div>
                  <label className={lbl}>{t('socialPosts.recurring.addPost')}</label>
                  <div className="flex gap-2">
                    <input className={inputCls} value={draftItem} onChange={e => setDraftItem(e.target.value)} placeholder={t('socialPosts.recurring.addPostPlaceholder')} />
                    <AIEnrichButton
                      placement="inline"
                      fieldLabel="Social media caption"
                      value={draftItem}
                      onChange={setDraftItem}
                      scope="social:write"
                      write
                      context={`One post in the rotation of the recurring post "${name}". Networks: ${platforms.map(p => PLATFORM_LABEL[p]).join(', ') || 'social media'}.`}
                    />
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={!draftItem.trim()}
                      onClick={() => {
                        setItems(xs => [...xs, { post: { caption: draftItem.trim() } }])
                        setDraftItem('')
                      }}
                    >
                      {t('socialPosts.recurring.add')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {mode === 'ai' && (
            <div className="space-y-3">
              <div>
                <label className={lbl}>{t('socialPosts.recurring.subject')}</label>
                {ecom ? (
                  <ServicePicker
                    services={services}
                    allowRotation
                    value={subject.id ?? ''}
                    onChange={id => setSubject({ kind: 'service', id: id || null, label: pickService(id)?.name ?? null })}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <SegmentedControl<'any' | 'category' | 'brand'>
                      ariaLabel={t('socialPosts.recurring.subject')}
                      value={subject.kind === 'service' ? 'any' : subject.kind}
                      onChange={kind => {
                        setSubject({ kind })
                        setSubjectText('')
                      }}
                      // i18n-keys: admin.marketing.socialPosts.recurring.subjects.*
                      options={(['any', 'category', 'brand'] as const).map(v => ({ value: v, label: t(`socialPosts.recurring.subjects.${v}`) }))}
                    />
                    {subject.kind !== 'any' && (
                      <div className="min-w-[14rem] flex-1">
                        <AdminTypeahead
                          type={subject.kind === 'brand' ? 'brands' : 'categories'}
                          value={subjectText}
                          onChange={v => {
                            setSubjectText(v)
                            if (!v) setSubject(s => ({ kind: s.kind }))
                          }}
                          onSelect={item => {
                            setSubjectText(item.label)
                            setSubject(s => ({ kind: s.kind, id: item.id, label: item.label }))
                          }}
                          placeholder={t('socialPosts.recurring.subjectSearch')}
                          inputClassName={inputCls}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="sm:max-w-xs">
                <label className={lbl}>{t('socialPosts.recurring.postLanguage')}</label>
                <AdminSelect sm value={language} options={[...new Set([...storeLocaleChoices(region?.country), language])].map(l => ({ value: l, label: LOCALE_INFO[l].label }))} onChange={v => setLanguage(v as Locale)} />
              </div>
              <div>
                <label className={lbl}>{t('socialPosts.recurring.brief')}</label>
                <AIEnrichButton
                  fieldLabel="Brief for the AI post writer"
                  value={brief}
                  onChange={setBrief}
                  scope="social:write"
                  maxLength={1000}
                  multiline
                  write
                  context={`Instructions for an AI that writes a fresh post on each run of the recurring post "${name}": what to talk about, tone, what to avoid.${subject.label ? ` Subject: ${subject.label}.` : ''} Networks: ${platforms.map(p => PLATFORM_LABEL[p]).join(', ') || 'social media'}. Posts are written in ${LOCALE_INFO[language].label}.`}
                >
                  <textarea rows={3} className={`${inputCls} resize-y pe-8`} value={brief} maxLength={1000} onChange={e => setBrief(e.target.value)} placeholder={t('socialPosts.recurring.briefPlaceholder')} />
                </AIEnrichButton>
              </div>
            </div>
          )}

          {mode !== 'same' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={lbl}>{t('socialPosts.recurring.sharedImage')}</label>
                <ImageUrlInput
                  value={sharedImage}
                  onChange={setSharedImage}
                  className={inputCls}
                  placeholder={t('socialPosts.composer.urlOrUpload')}
                  gallery={ecom ? false : undefined}
                  ai={{ feature: 'social_image', saveToGallery: ecom ? false : undefined, defaultPrompt: brief.slice(0, 160) || name, size: ['square', 'portrait', 'landscape', 'story'] }}
                />
              </div>
              <div>
                <label className={lbl}>{t('socialPosts.recurring.sharedLink')}</label>
                <input className={inputCls} value={sharedLink} onChange={e => setSharedLink(e.target.value)} placeholder={mode === 'ai' ? t('socialPosts.recurring.linkAuto') : 'https://...'} />
              </div>
              {serviceLink(setSharedLink)}
            </div>
          )}
        </div>

        {canApprove ? (
          <Toggle checked={requireApproval} onChange={setRequireApproval} label={t('socialPosts.recurring.requireApproval')} />
        ) : (
          <Banner ok>{t('socialPosts.recurring.approvalForced')}</Banner>
        )}

        {problems.length > 0 && <p className="text-xs text-foreground-muted">{problems.map(text => t('socialPosts.composer.problems.sentence', { text })).join(' ')}</p>}
        {error && <p className="text-xs text-red-500 [overflow-wrap:anywhere]">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} disabled={saving || problems.length > 0} onClick={save}>
            {saving ? tc('status.saving') : initial ? t('socialPosts.recurring.saveChanges') : t('socialPosts.recurring.create')}
          </button>
          <button type="button" className={btnGhost} onClick={() => onDone(false)}>
            {tc('actions.cancel')}
          </button>
        </div>
      </div>
    </Section>
  )
}
