'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react'
import { UI_STYLE_FONTS } from '@/lib/site/studio/ui-styles'
import { likedPage, WISH_LIMITS } from '@controller/lib/showcase-custom/wishes'
import type { CustomWishes } from '@controller/lib/showcase-custom/types'
import { Card } from '../../../_components/Card'
import { errorCls, fieldInput, fieldLabel, ghostBtn, primaryBtn } from '../../../../onboard/ui'
import { fontsLink } from '../../../../onboard/_studio/StylePreview'
import { uploadShowcaseImage } from '../../../../onboard/showcase/_builder/useShowcaseDetails'
import { readWishesDraft, useSaveOnLeave, writeWishesDraft } from './draft'
import Note from './Note'
import StepBar from './StepBar'
import { badLike, ColoursStep, LikesStep, LooksStep, PhotosStep } from './WishSteps'

// The owner's wishes for a custom design, one question after the other: what the site should bring them (one
// sentence is enough), looks to tap, colours, sites they like, what must and must not be on it, their own photos.
// What they type stays in this browser until it is sent (draft.ts), the question they were on too.
// i18n-keys: controller.ecom.showcaseCustom.wishes.*

const STEPS = ['bring', 'looks', 'colours', 'likes', 'must', 'photos'] as const
const HINT: Partial<Record<(typeof STEPS)[number], string>> = { bring: 'bringHint', looks: 'looksHint', colours: 'coloursHint', likes: 'likesHint', photos: 'photosHint' }
const Q = 'cw-q'
const ERROR = 'cw-error'
const HINT_ID = 'cw-hint'

const withLike = (w: CustomWishes): CustomWishes => ({ ...w, likes: w.likes.length ? w.likes : [''] })
const finished = (f: CustomWishes): CustomWishes => ({
  text: f.text.trim(), looks: f.looks, colours: f.colours, likes: f.likes.map(l => likedPage(l)).filter((l): l is string => !!l),
  must: f.must.trim(), mustNot: f.mustNot.trim(), photos: f.photos,
})
const smooth = () => (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')

export default function WishesForm({ siteId, siteName, initial, fromCall, busy, notice, onNext }: {
  siteId: string
  siteName: string
  initial: CustomWishes
  fromCall: boolean
  busy: boolean
  /** Why the last save did not get through, shown above the buttons. */
  notice?: ReactNode
  onNext: (w: CustomWishes) => void
}) {
  const t = useTranslations('controller.ecom')
  const tc = useTranslations('common')
  const w = (k: string, v?: Record<string, string | number>) => t(`showcaseCustom.wishes.${k}`, v)
  const [form, setForm] = useState(() => withLike(initial))
  const [step, setStep] = useState(0)
  const [restored, setRestored] = useState(false)
  const [uploading, setUploading] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const touched = useRef(false)
  const moved = useRef(false)
  const box = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const fonts = fontsLink(UI_STYLE_FONTS)
  const at = STEPS[step]
  const last = step === STEPS.length - 1

  const patch = (p: Partial<CustomWishes> | ((f: CustomWishes) => Partial<CustomWishes>)) => {
    touched.current = true
    setForm(f => ({ ...f, ...(typeof p === 'function' ? p(f) : p) }))
  }

  // A draft from before wins over what the page brought (the call's wishes or the saved ones): it is newer.
  useEffect(() => {
    const d = readWishesDraft(siteId)
    if (!d) return
    setForm(withLike(d.wishes))
    setStep(Math.min(d.step, STEPS.length - 1))
    setRestored(true)
  }, [siteId])
  useEffect(() => {
    if (touched.current) writeWishesDraft(siteId, { wishes: form, step })
  }, [siteId, form, step])
  useSaveOnLeave(() => {
    if (touched.current) writeWishesDraft(siteId, { wishes: form, step })
  })

  // A new question: its heading takes the focus, and the card's top comes into view when it was scrolled away.
  useEffect(() => {
    if (!moved.current) return
    heading.current?.focus({ preventScroll: true })
    const el = box.current
    if (el && el.getBoundingClientRect().top < 64) el.scrollIntoView?.({ block: 'start', behavior: smooth() })
  }, [step])

  function go(to: number) {
    touched.current = true
    moved.current = true
    setProblem(null)
    setStep(to)
  }

  function fail(to: number, message: string) {
    if (to !== step) go(to)
    setProblem(message)
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
  }

  function next() {
    const shortText = form.text.trim().length < 3
    const badLikes = form.likes.some(badLike)
    if (at === 'bring' && shortText) return fail(0, t('showcaseCustom.problem.wishes'))
    if (at === 'likes' && badLikes) return fail(3, w('likeBad'))
    if (!last) return go(step + 1)
    // A draft can bring back an earlier answer that no longer holds: it is asked again where it stands.
    if (shortText) return fail(0, t('showcaseCustom.problem.wishes'))
    if (badLikes) return fail(3, w('likeBad'))
    setProblem(null)
    onNext(finished(form))
  }

  async function addPhotos(files: File[]) {
    const picked = files.slice(0, Math.max(0, WISH_LIMITS.photos - form.photos.length - uploading))
    if (!picked.length) return
    setUploading(n => n + picked.length)
    setProblem(null)
    await Promise.all(
      picked.map(f =>
        uploadShowcaseImage(f, 'work', siteId)
          .then(url => patch(p => ({ photos: p.photos.length < WISH_LIMITS.photos ? [...p.photos, url] : p.photos })))
          .catch(() => setProblem(w('uploadFailed')))
          .finally(() => setUploading(n => n - 1))
      )
    )
  }

  const onEnter = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    next()
  }
  const described = [HINT[at] ? HINT_ID : '', problem ? ERROR : ''].filter(Boolean).join(' ') || undefined
  const textBad = at === 'bring' && !!problem

  return (
    <div ref={box} className="scroll-mt-20 max-md:[&_input]:scroll-mb-24 max-md:[&_textarea]:scroll-mb-24">
      <Card title={w('heading')}>
        {fonts && <link rel="stylesheet" href={fonts} />}
        <p className="text-xs font-medium text-foreground-muted">{w('progress', { n: step + 1, count: STEPS.length })}</p>
        <div aria-hidden className="mt-2 flex gap-1">
          {STEPS.map((s, i) => <span key={s} className={`h-1 flex-1 rounded-full ${i <= step ? 'ecom-accent-bg' : 'bg-border-default'}`} />)}
        </div>

        {at === 'bring' && fromCall && !restored && <Note id={`custom-from-call:${siteId}`} className="mt-5">{w('fromCall')}</Note>}

        <h3 ref={heading} id={Q} tabIndex={-1} className="mt-5 break-words font-display text-lg font-bold text-foreground outline-none">{w(at)}</h3>
        <div className="mt-3">
          {at === 'bring' && (
            <textarea rows={3} maxLength={WISH_LIMITS.text} value={form.text} onChange={e => patch({ text: e.target.value })} onKeyDown={onEnter} enterKeyHint="next"
              placeholder={w('bringPlaceholder')} aria-labelledby={Q} aria-describedby={described} aria-invalid={textBad} className={fieldInput} />
          )}
          {at === 'looks' && <LooksStep siteName={siteName} looks={form.looks} labelledBy={Q} onChange={looks => patch({ looks })} />}
          {at === 'colours' && <ColoursStep colours={form.colours} labelledBy={Q} onChange={colours => patch({ colours })} />}
          {at === 'likes' && <LikesStep likes={form.likes} labelledBy={Q} describedBy={described} onChange={likes => patch({ likes })} onEnter={next} />}
          {at === 'must' && (
            <div className="space-y-4">
              <textarea rows={3} maxLength={WISH_LIMITS.must} value={form.must} onChange={e => patch({ must: e.target.value })} placeholder={w('mustPlaceholder')} aria-labelledby={Q} className={fieldInput} />
              <div>
                <label htmlFor="cw-must-not" className={fieldLabel}>{w('mustNot')}</label>
                <textarea id="cw-must-not" rows={3} maxLength={WISH_LIMITS.mustNot} value={form.mustNot} onChange={e => patch({ mustNot: e.target.value })} placeholder={w('mustNotPlaceholder')} className={fieldInput} />
              </div>
            </div>
          )}
          {at === 'photos' && (
            <PhotosStep photos={form.photos} uploading={uploading} labelledBy={Q} onFiles={addPhotos} onRemove={url => patch(p => ({ photos: p.photos.filter(v => v !== url) }))} />
          )}
          {HINT[at] && <p id={HINT_ID} className="mt-2 text-xs text-foreground-muted">{w(HINT[at]!, { count: WISH_LIMITS.photos })}</p>}
          {problem && <p id={ERROR} role="alert" className={`${errorCls} mt-2 text-sm`}>{problem}</p>}
        </div>

        {notice}
        <StepBar>
          {step > 0 && (
            <button type="button" onClick={() => go(step - 1)} disabled={busy} className={ghostBtn}>
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden /> {tc('actions.back')}
            </button>
          )}
          <button type="button" onClick={next} disabled={busy || uploading > 0} className={primaryBtn}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} {w('next')} {!busy && <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />}
          </button>
        </StepBar>
      </Card>
    </div>
  )
}
