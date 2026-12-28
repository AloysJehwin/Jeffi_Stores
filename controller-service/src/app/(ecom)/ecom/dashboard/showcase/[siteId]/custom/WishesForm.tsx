'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, ImagePlus, Loader2, Plus, X } from 'lucide-react'
import { UI_STYLES, UI_STYLE_FONTS, type UiStyle } from '@/lib/site/studio/ui-styles'
import { likedPage, WISH_LIMITS } from '@controller/lib/showcase-custom/wishes'
import type { CustomWishes } from '@controller/lib/showcase-custom/types'
import { Card } from '../../../_components/Card'
import { choiceCardCls, focusRing, SelectedMark } from '../../../../_ui'
import { errorCls, fieldInput, fieldLabel, ghostBtn, noteCls, primaryBtn } from '../../../../onboard/ui'
import { fontsLink, MiniUi, styleBlurb } from '../../../../onboard/_studio/StylePreview'
import { uploadShowcaseImage } from '../../../../onboard/showcase/_builder/useShowcaseDetails'

// The owner's wishes for a custom design, on one short page: what the site should bring them (one sentence is
// enough), looks to tap, colours, pages they like, what must and must not be on it, their own photos.
// i18n-keys: controller.ecom.showcaseCustom.wishes.*

const SWATCHES = ['#1f2937', '#b91c1c', '#c2410c', '#ca8a04', '#15803d', '#0f766e', '#1d4ed8', '#6d28d9', '#be185d', '#78350f']
const styleLook = (s: UiStyle) => ({ display: s.fonts[0][0], body: s.fonts[0][1], ...s.sample, ...s.tokens })
const hint = 'mt-1 text-xs text-foreground-muted'

export default function WishesForm({ siteId, siteName, initial, fromCall, busy, onNext }: {
  siteId: string
  siteName: string
  initial: CustomWishes
  fromCall: boolean
  busy: boolean
  onNext: (w: CustomWishes) => void
}) {
  const t = useTranslations('controller.ecom')
  const w = (k: string, v?: Record<string, string | number>) => t(`showcaseCustom.wishes.${k}`, v)
  const [text, setText] = useState(initial.text)
  const [looks, setLooks] = useState(initial.looks)
  const [colours, setColours] = useState(initial.colours)
  const [likes, setLikes] = useState(initial.likes.length ? initial.likes : [''])
  const [must, setMust] = useState(initial.must)
  const [mustNot, setMustNot] = useState(initial.mustNot)
  const [photos, setPhotos] = useState(initial.photos)
  const [uploading, setUploading] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const files = useRef<HTMLInputElement>(null)
  const fonts = fontsLink(UI_STYLE_FONTS)

  const badLike = (v: string) => !!v.trim() && !likedPage(v)
  const toggleLook = (id: string) => setLooks(l => (l.includes(id) ? l.filter(x => x !== id) : l.length < WISH_LIMITS.looks ? [...l, id] : l))
  const addColour = (c: string) => setColours(l => (l.includes(c) || l.length >= WISH_LIMITS.colours ? l : [...l, c.toLowerCase()]))

  async function addPhotos(list: FileList | null) {
    const picked = [...(list ?? [])].slice(0, WISH_LIMITS.photos - photos.length)
    if (!picked.length) return
    setUploading(n => n + picked.length)
    setProblem(null)
    await Promise.all(
      picked.map(f =>
        uploadShowcaseImage(f, 'work', siteId)
          .then(url => setPhotos(p => (p.length < WISH_LIMITS.photos ? [...p, url] : p)))
          .catch(() => setProblem(w('uploadFailed')))
          .finally(() => setUploading(n => n - 1))
      )
    )
    if (files.current) files.current.value = ''
  }

  function next() {
    if (text.trim().length < 3) return setProblem(t('showcaseCustom.problem.wishes'))
    if (likes.some(badLike)) return setProblem(w('likeBad'))
    setProblem(null)
    onNext({ text: text.trim(), looks, colours, likes: likes.map(l => likedPage(l)).filter((l): l is string => !!l), must: must.trim(), mustNot: mustNot.trim(), photos })
  }

  return (
    <Card title={w('heading')}>
      {fonts && <link rel="stylesheet" href={fonts} />}
      <div className="space-y-6 max-md:space-y-5">
        {fromCall && <p className={`${noteCls} org-sand text-foreground`}>{w('fromCall')}</p>}

        <div>
          <label htmlFor="cw-text" className={fieldLabel}>{w('bring')}</label>
          <textarea id="cw-text" rows={2} maxLength={WISH_LIMITS.text} value={text} onChange={e => setText(e.target.value)} placeholder={w('bringPlaceholder')} className={fieldInput} />
          <p className={hint}>{w('bringHint')}</p>
        </div>

        <div>
          <p className={fieldLabel} id="cw-looks">{w('looks')}</p>
          <div role="group" aria-labelledby="cw-looks" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {UI_STYLES.map(s => {
              const on = looks.includes(s.id)
              const full = !on && looks.length >= WISH_LIMITS.looks
              return (
                <button key={s.id} type="button" aria-pressed={on} disabled={full} onClick={() => toggleLook(s.id)}
                  className={`${choiceCardCls(on)} relative flex min-w-0 flex-col overflow-hidden text-start disabled:opacity-50`}>
                  <MiniUi look={styleLook(s)} title={siteName} />
                  <span className="block break-words px-3 py-2">
                    <span className="block text-sm font-semibold text-foreground">{s.name}</span>
                    <span className="block text-xs text-foreground-secondary">{styleBlurb(t, s)}</span>
                  </span>
                  {on && <SelectedMark className="absolute end-2 top-2" />}
                </button>
              )
            })}
          </div>
          <p className={hint}>{w('looksHint')}</p>
        </div>

        <div>
          <p className={fieldLabel} id="cw-colours">{w('colours')}</p>
          <div role="group" aria-labelledby="cw-colours" className="flex flex-wrap items-center gap-2">
            {SWATCHES.map(c => {
              const on = colours.includes(c)
              return (
                <button key={c} type="button" aria-label={c} aria-pressed={on} onClick={() => (on ? setColours(l => l.filter(x => x !== c)) : addColour(c))}
                  className={`h-9 w-9 rounded-full border border-border-default max-md:h-control max-md:w-control ${focusRing} ${on ? 'ring-2 ring-foreground ring-offset-2' : ''}`} style={{ background: c }} />
              )
            })}
            <label title={w('otherColour')} className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-border-default text-foreground-secondary focus-within:ring-2 focus-within:ring-offset-2 max-md:h-control max-md:w-control">
              <Plus className="h-4 w-4" aria-hidden />
              <input type="color" aria-label={w('otherColour')} onChange={e => addColour(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
            </label>
          </div>
          {colours.some(c => !SWATCHES.includes(c)) && (
            <div className="mt-2 flex flex-wrap gap-2">
              {colours.filter(c => !SWATCHES.includes(c)).map(c => (
                <button key={c} type="button" onClick={() => setColours(l => l.filter(x => x !== c))} aria-label={w('remove')}
                  className={`inline-flex items-center gap-1.5 rounded-full border border-border-default px-2.5 py-1 text-xs max-md:min-h-control ${focusRing}`}>
                  <span className="h-4 w-4 rounded-full" style={{ background: c }} aria-hidden /> <span className="font-mono">{c}</span> <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              ))}
            </div>
          )}
          <p className={hint}>{w('coloursHint')}</p>
        </div>

        <div>
          <p className={fieldLabel} id="cw-likes">{w('likes')}</p>
          <div role="group" aria-labelledby="cw-likes" className="space-y-2">
            {likes.map((l, i) => (
              <div key={i} className="flex items-center gap-2">
                <input dir="ltr" inputMode="url" aria-label={w('likeLabel', { n: i + 1 })} value={l} maxLength={WISH_LIMITS.url} placeholder={w('likePlaceholder')}
                  onChange={e => setLikes(x => x.map((v, j) => (j === i ? e.target.value : v)))} aria-invalid={badLike(l)} className={fieldInput} />
                {likes.length > 1 && (
                  <button type="button" onClick={() => setLikes(x => x.filter((_, j) => j !== i))} aria-label={w('remove')} className={`${ghostBtn} shrink-0 px-3`}>
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
            ))}
          </div>
          {likes.length < WISH_LIMITS.likes && (
            <button type="button" onClick={() => setLikes(x => [...x, ''])} className={`${ghostBtn} mt-1 px-2`}>
              <Plus className="h-4 w-4" aria-hidden /> {w('addLike')}
            </button>
          )}
          {likes.some(badLike) && <p className={`${errorCls} mt-1 text-xs`}>{w('likeBad')}</p>}
          <p className={hint}>{w('likesHint')}</p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="cw-must" className={fieldLabel}>{w('must')}</label>
            <textarea id="cw-must" rows={2} maxLength={WISH_LIMITS.must} value={must} onChange={e => setMust(e.target.value)} placeholder={w('mustPlaceholder')} className={fieldInput} />
          </div>
          <div>
            <label htmlFor="cw-must-not" className={fieldLabel}>{w('mustNot')}</label>
            <textarea id="cw-must-not" rows={2} maxLength={WISH_LIMITS.mustNot} value={mustNot} onChange={e => setMustNot(e.target.value)} placeholder={w('mustNotPlaceholder')} className={fieldInput} />
          </div>
        </div>

        <div>
          <p className={fieldLabel} id="cw-photos">{w('photos')}</p>
          <div role="group" aria-labelledby="cw-photos" className="flex flex-wrap gap-2">
            {photos.map(p => (
              <div key={p} className="relative h-20 w-20 overflow-hidden rounded-xl border border-border-default">
                {/* eslint-disable-next-line @next/next/no-img-element -- a picture of the owner's own upload */}
                <img src={p} alt="" className="h-full w-full object-cover" />
                <button type="button" onClick={() => setPhotos(x => x.filter(v => v !== p))} aria-label={w('remove')}
                  className={`absolute end-1 top-1 inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white max-md:hit-44 ${focusRing}`}>
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            ))}
            {photos.length + uploading < WISH_LIMITS.photos && (
              <button type="button" onClick={() => files.current?.click()} disabled={uploading > 0}
                className={`inline-flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border-default text-xs text-foreground-secondary ${focusRing}`}>
                {uploading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <ImagePlus className="h-5 w-5" aria-hidden />}
                {uploading ? w('uploading') : w('addPhotos')}
              </button>
            )}
          </div>
          <input ref={files} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={e => addPhotos(e.target.files)} />
          <p className={hint}>{w('photosHint', { count: WISH_LIMITS.photos })}</p>
        </div>

        {problem && <p role="alert" className={`${errorCls} text-sm`}>{problem}</p>}
        <div className="flex justify-end border-t border-border-default pt-5">
          <button type="button" onClick={next} disabled={busy || uploading > 0} className={primaryBtn}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} {w('next')} {!busy && <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />}
          </button>
        </div>
      </div>
    </Card>
  )
}
