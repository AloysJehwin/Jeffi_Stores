'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import AIEnrichButton, { ECOM_ENRICH_ENDPOINT } from '@/components/admin/AIEnrichButton'
import { ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff, ImagePlus, Loader2, Plus, Sparkles, Star, Trash2 } from 'lucide-react'
import { Card } from '../../../dashboard/_components/Card'
import { errorCls, fieldInput, fieldLabel, Rise, secondaryBtn } from '../../ui'
import { SHOWCASE_LIMITS } from '@/lib/showcase/clean'
import type { ShowcaseContent, ShowcaseFaq, ShowcasePagePicture, ShowcaseReview, ShowcaseService, ShowcaseStat, ShowcaseWork } from '@/lib/showcase/types'
import ImageField from './ImageField'
import { uploadShowcaseImage } from './useShowcaseDetails'
import { businessSubject } from '@/lib/showcase/spots'
import type { DetailsForm } from './model'

// What the page shows besides the business: services, work samples, what clients say, numbers and questions. Each is
// optional; the page's sections for one stay hidden until it has something.

const inp = fieldInput
const lbl = fieldLabel

type ListKey = Exclude<keyof ShowcaseContent, 'pictures'>

/** An item the owner changed is theirs: the AI's mark goes. */
function edited<T>(item: T, patch: Partial<T>): T {
  const { ai: _ai, ...rest } = { ...item, ...patch } as T & { ai?: boolean }
  return rest as T
}

function ListCard<T>({
  title,
  hint,
  items,
  limit,
  update,
  blank,
  addLabel,
  render,
  extra,
  aiNote,
  hiding,
}: {
  title: string
  hint: string
  items: T[]
  limit: number
  /** Changes the list from its latest state (an upload finishing late keeps edits made meanwhile). */
  update: (fn: (items: T[]) => T[]) => void
  blank: () => T
  addLabel: string
  render: (item: T, set: (patch: Partial<T>) => void, i: number) => ReactNode
  extra?: ReactNode
  /** What an item the AI suggested or made says until the owner edits it. */
  aiNote?: string
  /** Taking an item off hides it, kept so it can come back; the hidden ones wait folded under the list. */
  hiding?: { hide: string; title: (count: number) => string; again: string; name: (item: T) => string }
}) {
  const t = useTranslations('controller.ecom')
  const isHidden = (x: T) => !!hiding && !!(x as { hidden?: boolean }).hidden
  const all = items.map((item, i) => ({ item, i }))
  const shown = all.filter(e => !isHidden(e.item))
  const away = all.filter(e => isHidden(e.item))
  // An item trades places with its visible neighbour, past any hidden ones between them.
  const move = (from: number, to: number) =>
    update(list => {
      const next = [...list]
      const [it] = next.splice(from, 1)
      next.splice(to, 0, it)
      return next
    })
  const setHidden = (i: number, on: boolean) =>
    update(list =>
      list.map((x, j) => {
        if (j !== i) return x
        if (on) return { ...x, hidden: true } as T
        const { hidden: _hidden, ...rest } = x as T & { hidden?: boolean }
        return rest as T
      }),
    )
  return (
    <Rise i={1}>
      <Card title={title}>
        <p className="-mt-2 mb-4 text-xs text-foreground-muted">{hint}</p>
        <ol className="space-y-3">
          {shown.map(({ item, i }, k) => (
            <li key={i} className="rounded-xl border border-border-default bg-surface p-3 motion-safe:animate-fade-in-up sm:p-4">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  {(item as { ai?: boolean }).ai && (
                    <p className="org-sand mb-2 inline-flex max-w-full items-center gap-1.5 rounded-2xl px-2.5 py-1 text-xs text-foreground-secondary">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" /> {aiNote ?? t('showcase.content.suggested')}
                    </p>
                  )}
                  {render(item, patch => update(list => list.map((x, j) => (j === i ? edited(x, patch) : x))), i)}
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <button type="button" onClick={() => k > 0 && move(i, shown[k - 1].i)} disabled={k === 0} aria-label={t('showcase.content.moveUp')} className="org-square ecom-focus grid h-11 w-9 place-items-center rounded-lg text-foreground-muted ecom-hover hover:text-foreground disabled:opacity-30 md:h-8 sm:w-8">
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => k < shown.length - 1 && move(i, shown[k + 1].i)} disabled={k === shown.length - 1} aria-label={t('showcase.content.moveDown')} className="org-square ecom-focus grid h-11 w-9 place-items-center rounded-lg text-foreground-muted ecom-hover hover:text-foreground disabled:opacity-30 md:h-8 sm:w-8">
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => (hiding ? setHidden(i, true) : update(list => list.filter((_, j) => j !== i)))} aria-label={hiding ? hiding.hide : t('showcase.content.remove')} className="org-square ecom-focus grid h-11 w-9 place-items-center rounded-lg text-foreground-muted ecom-hover hover:text-red-700 md:h-8 sm:w-8">
                    {hiding ? <EyeOff className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ol>
        {hiding && away.length > 0 && (
          <details className="group mt-3 rounded-xl border border-border-default bg-surface">
            <summary className="ecom-focus flex cursor-pointer select-none list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-foreground-secondary max-md:min-h-control sm:px-4 [&::-webkit-details-marker]:hidden">
              {hiding.title(away.length)}
              <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <ul className="space-y-2 border-t border-border-default px-3 py-3 sm:px-4">
              {away.map(({ item, i }) => (
                <li key={i} className="flex items-center gap-3">
                  <span className="line-clamp-2 min-w-0 flex-1 break-words text-sm text-foreground-secondary">{hiding.name(item)}</span>
                  <button type="button" onClick={() => setHidden(i, false)} className={secondaryBtn}>
                    <Eye className="h-4 w-4" /> {hiding.again}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {items.length < limit && (
            <button type="button" onClick={() => update(list => [...list, blank()].slice(0, limit))} className={secondaryBtn}>
              <Plus className="h-4 w-4" /> {addLabel}
            </button>
          )}
          {extra}
          {items.length >= limit && <span className="text-xs text-foreground-muted">{t('showcase.content.upTo', { limit })}</span>}
        </div>
      </Card>
    </Rise>
  )
}

/** Several work pictures at once: each uploaded becomes a work sample to caption. */
function AddPictures({ room, onAdd, siteId }: { room: number; onAdd: (urls: string[]) => void; siteId: string | null }) {
  const t = useTranslations('controller.ecom')
  const [busy, setBusy] = useState(0)
  const [error, setError] = useState<string | null>(null)
  async function pick(files: File[]) {
    setError(null)
    const list = files.slice(0, room)
    setBusy(list.length)
    const urls: string[] = []
    for (const f of list) {
      try {
        urls.push(await uploadShowcaseImage(f, 'work', siteId))
      } catch (e) {
        setError((e as Error).message || t('showcase.upload.failed'))
      }
      setBusy(n => n - 1)
    }
    if (urls.length) onAdd(urls)
  }
  return (
    <>
      <label className={`${secondaryBtn} cursor-pointer ${busy ? 'pointer-events-none opacity-60' : ''}`}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
        {busy ? t('showcase.content.uploading', { count: busy }) : t('showcase.content.addPictures')}
        <input
          type="file"
          accept=".png,.jpg,.jpeg,.webp"
          multiple
          className="sr-only"
          disabled={!!busy || room <= 0}
          onChange={e => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (files.length) void pick(files)
          }}
        />
      </label>
      {error && <span role="alert" className={`min-w-0 break-words text-xs ${errorCls}`}>{error}</span>}
    </>
  )
}

function Stars({ value, onChange }: { value: number | undefined; onChange: (v: number | undefined) => void }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className="flex items-center gap-0.5" role="radiogroup" aria-label={t('showcase.content.rating')}>
      {[1, 2, 3, 4, 5].map(n => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={t('showcase.content.stars', { count: n })}
          onClick={() => onChange(value === n ? undefined : n)}
          className="ecom-focus rounded p-0.5 text-[var(--org-gold)] transition-transform motion-safe:hover:scale-110 max-md:grid max-md:size-control max-md:place-items-center"
        >
          <Star className={`h-5 w-5 ${value && n <= value ? 'fill-current' : 'opacity-35'}`} />
        </button>
      ))}
    </div>
  )
}

export default function ContentFields({ form, setForm, siteId }: { form: DetailsForm; setForm: (f: (f: DetailsForm) => DetailsForm) => void; siteId: string | null }) {
  const t = useTranslations('controller.ecom')
  const c = form.content
  const subject = businessSubject(form.business, c)
  const setList =
    <K extends ListKey>(key: K) =>
    (fn: (items: ShowcaseContent[K]) => ShowcaseContent[K]) =>
      setForm(f => ({ ...f, content: { ...f.content, [key]: fn(f.content[key]) } }))

  return (
    <div className="space-y-4">
      <ListCard<ShowcaseService>
        title={t('showcase.content.services.title')}
        hint={t('showcase.content.services.hint')}
        items={c.services}
        limit={SHOWCASE_LIMITS.services}
        update={setList('services')}
        blank={() => ({ title: '', description: '', price: '', image: null })}
        addLabel={t('showcase.content.services.add')}
        render={(s, set, i) => (
          <div className="flex flex-col gap-3 sm:flex-row">
            <ImageField value={s.image} onChange={image => set({ image, credit: undefined })} onPicture={p => set({ image: p.image, credit: p.credit ?? undefined })} subject={s.title.trim() || subject} kind="service" label={t('showcase.content.pictureOptional')} className="h-24 w-24" siteId={siteId} />
            <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-[1fr_10rem]">
              <div>
                <label htmlFor={`sv-title-${i}`} className={lbl}>
                  {t('showcase.content.services.service')}
                </label>
                <input id={`sv-title-${i}`} className={inp} maxLength={120} placeholder={t('showcase.content.services.servicePlaceholder')} value={s.title} onChange={e => set({ title: e.target.value })} />
              </div>
              <div>
                <label htmlFor={`sv-price-${i}`} className={lbl}>
                  {t('showcase.site.price')}
                </label>
                <input id={`sv-price-${i}`} className={inp} maxLength={60} placeholder={t('showcase.content.services.pricePlaceholder')} value={s.price ?? ''} onChange={e => set({ price: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={`sv-desc-${i}`} className={lbl}>
                  {t('showcase.content.description')}
                </label>
                <AIEnrichButton fieldLabel={t('showcase.content.description')} value={s.description ?? ''} onChange={v => set({ description: v })} scope="settings:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" literal multiline write={!!s.title.trim()} maxLength={600} context={`Description of the service "${s.title}"${s.price ? ` (${s.price})` : ''} on the website of ${subject}. A few sentences for customers.`}>
                  <textarea id={`sv-desc-${i}`} className={`${inp} h-20 resize-y pe-8`} maxLength={600} value={s.description ?? ''} onChange={e => set({ description: e.target.value })} />
                </AIEnrichButton>
              </div>
            </div>
          </div>
        )}
      />

      <ListCard<ShowcaseWork>
        title={t('showcase.content.work.title')}
        hint={t('showcase.content.work.hint')}
        items={c.work}
        limit={SHOWCASE_LIMITS.work}
        update={setList('work')}
        blank={() => ({ title: '', description: '', image: '', link: '' })}
        addLabel={t('showcase.content.work.add')}
        extra={
          <AddPictures
            siteId={siteId}
            room={SHOWCASE_LIMITS.work - c.work.length}
            onAdd={urls =>
              setForm(f => ({ ...f, content: { ...f.content, work: [...f.content.work, ...urls.map(image => ({ title: '', description: '', image, link: '' }))].slice(0, SHOWCASE_LIMITS.work) } }))
            }
          />
        }
        render={(w, set, i) => (
          <div className="flex flex-col gap-3 sm:flex-row">
            <ImageField value={w.image} onChange={image => set({ image: image ?? '' })} kind="work" label={t('showcase.content.picture')} className="h-24 w-24" siteId={siteId} />
            <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`wk-title-${i}`} className={lbl}>
                  {t('showcase.content.work.workTitle')}
                </label>
                <input id={`wk-title-${i}`} className={inp} maxLength={120} value={w.title} onChange={e => set({ title: e.target.value })} />
              </div>
              <div>
                <label htmlFor={`wk-link-${i}`} className={lbl}>
                  {t('showcase.content.work.link')}
                </label>
                <input id={`wk-link-${i}`} className={inp} inputMode="url" maxLength={500} placeholder="https://" value={w.link ?? ''} onChange={e => set({ link: e.target.value.trim() })} />
                {w.link && !/^https:\/\//i.test(w.link) && <p className={`mt-1 text-xs ${errorCls}`}>{t('showcase.content.work.linkNote')}</p>}
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={`wk-desc-${i}`} className={lbl}>
                  {t('showcase.content.description')}
                </label>
                <AIEnrichButton fieldLabel={t('showcase.content.description')} value={w.description ?? ''} onChange={v => set({ description: v })} scope="settings:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" literal maxLength={600} context={`Caption of the past-work item "${w.title}" in the portfolio on the website of ${subject}. One or two short sentences.`}>
                  <input id={`wk-desc-${i}`} className={`${inp} pe-8`} maxLength={600} value={w.description ?? ''} onChange={e => set({ description: e.target.value })} />
                </AIEnrichButton>
              </div>
              {!w.image && <p className={`text-xs sm:col-span-2 ${errorCls}`}>{t('showcase.content.work.needPicture')}</p>}
            </div>
          </div>
        )}
      />

      <ListCard<ShowcasePagePicture>
        title={t('showcase.content.pictures.title')}
        hint={t('showcase.content.pictures.hint')}
        items={c.pictures ?? []}
        limit={SHOWCASE_LIMITS.pictures}
        update={fn => setForm(f => ({ ...f, content: { ...f.content, pictures: fn(f.content.pictures ?? []) } }))}
        blank={() => ({ image: '', alt: '' })}
        addLabel={t('showcase.content.pictures.add')}
        aiNote={t('showcase.content.pictures.aiNote')}
        render={(p, set, i) => (
          <div className="flex flex-col gap-3 sm:flex-row">
            <ImageField
              value={p.image}
              onChange={image => set({ image: image ?? '', credit: undefined })}
              onPicture={x => set({ image: x.image, credit: x.credit ?? undefined, ...(x.alt ? { alt: x.alt } : {}) })}
              subject={subject}
              kind="work"
              label={t('showcase.content.picture')}
              className="h-24 w-24"
              siteId={siteId}
            />
            <div className="min-w-0 flex-1">
              <label htmlFor={`pc-alt-${i}`} className={lbl}>
                {t('showcase.content.pictures.alt')}
              </label>
              <input id={`pc-alt-${i}`} className={inp} maxLength={120} placeholder={t('showcase.content.pictures.altPlaceholder')} value={p.alt ?? ''} onChange={e => set({ alt: e.target.value })} />
            </div>
          </div>
        )}
      />

      <ListCard<ShowcaseReview>
        title={t('showcase.content.reviews.title')}
        hint={t('showcase.content.reviews.hint')}
        items={c.reviews}
        limit={SHOWCASE_LIMITS.reviews}
        update={setList('reviews')}
        blank={() => ({ name: '', quote: '', source: '' })}
        addLabel={t('showcase.content.reviews.add')}
        hiding={{
          hide: t('showcase.content.reviews.hide'),
          title: count => t('showcase.content.reviews.hidden', { count }),
          again: t('showcase.content.reviews.showAgain'),
          name: r => r.name || r.quote,
        }}
        render={(r, set, i) => (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`rv-name-${i}`} className={lbl}>
                {t('showcase.content.reviews.name')}
              </label>
              <input id={`rv-name-${i}`} className={inp} maxLength={80} value={r.name} onChange={e => set({ name: e.target.value })} />
            </div>
            <div>
              <label htmlFor={`rv-source-${i}`} className={lbl}>
                {t('showcase.content.reviews.source')}
              </label>
              <input id={`rv-source-${i}`} className={inp} maxLength={60} placeholder={t('showcase.content.reviews.sourcePlaceholder')} value={r.source ?? ''} onChange={e => set({ source: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`rv-quote-${i}`} className={lbl}>
                {t('showcase.content.reviews.review')}
              </label>
              <textarea id={`rv-quote-${i}`} className={`${inp} h-20 resize-y`} maxLength={800} value={r.quote} onChange={e => set({ quote: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <span className={lbl}>{t('showcase.content.rating')}</span>
              <Stars value={r.rating} onChange={rating => set({ rating })} />
            </div>
          </div>
        )}
      />

      <ListCard<ShowcaseStat>
        title={t('showcase.content.stats.title')}
        hint={t('showcase.content.stats.hint')}
        items={c.stats}
        limit={SHOWCASE_LIMITS.stats}
        update={setList('stats')}
        blank={() => ({ value: '', label: '' })}
        addLabel={t('showcase.content.stats.add')}
        render={(s, set, i) => (
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-[7rem_minmax(0,1fr)]">
            <div>
              <label htmlFor={`st-value-${i}`} className={lbl}>
                {t('showcase.content.stats.number')}
              </label>
              <input id={`st-value-${i}`} className={inp} maxLength={30} placeholder="500+" value={s.value} onChange={e => set({ value: e.target.value })} />
            </div>
            <div>
              <label htmlFor={`st-label-${i}`} className={lbl}>
                {t('showcase.content.stats.label')}
              </label>
              <input id={`st-label-${i}`} className={inp} maxLength={80} placeholder={t('showcase.content.stats.labelPlaceholder')} value={s.label} onChange={e => set({ label: e.target.value })} />
            </div>
          </div>
        )}
      />

      <ListCard<ShowcaseFaq>
        title={t('showcase.content.faqs.title')}
        hint={t('showcase.content.faqs.hint')}
        items={c.faqs}
        limit={SHOWCASE_LIMITS.faqs}
        update={setList('faqs')}
        blank={() => ({ q: '', a: '' })}
        addLabel={t('showcase.content.faqs.add')}
        render={(f, set, i) => (
          <div className="space-y-3">
            <div>
              <label htmlFor={`fq-q-${i}`} className={lbl}>
                {t('showcase.content.faqs.question')}
              </label>
              <input id={`fq-q-${i}`} className={inp} maxLength={200} value={f.q} onChange={e => set({ q: e.target.value })} />
            </div>
            <div>
              <label htmlFor={`fq-a-${i}`} className={lbl}>
                {t('showcase.content.faqs.answer')}
              </label>
              {/* Improve only: the answer's facts are the owner's. */}
              <AIEnrichButton fieldLabel={t('showcase.content.faqs.answer')} value={f.a} onChange={v => set({ a: v })} scope="settings:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" literal multiline maxLength={1500} context={`Answer to the FAQ "${f.q}" on the website of ${subject}.`}>
                <textarea id={`fq-a-${i}`} className={`${inp} h-20 resize-y pe-8`} maxLength={1500} value={f.a} onChange={e => set({ a: e.target.value })} />
              </AIEnrichButton>
            </div>
          </div>
        )}
      />
    </div>
  )
}
