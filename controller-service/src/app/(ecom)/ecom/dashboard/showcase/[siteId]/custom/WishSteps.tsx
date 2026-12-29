'use client'

import { useEffect, useRef, type ChangeEvent, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { Camera, ImagePlus, Loader2, Plus, X } from 'lucide-react'
import { UI_STYLES, type UiStyle } from '@/lib/site/studio/ui-styles'
import { likedPage, WISH_LIMITS } from '@controller/lib/showcase-custom/wishes'
import { choiceCardCls, focusRing, SelectedMark } from '../../../../_ui'
import { fieldInput, ghostBtn, secondaryBtn } from '../../../../onboard/ui'
import { MiniUi, styleBlurb } from '../../../../onboard/_studio/StylePreview'

// The questions of the wishes that are more than one field: looks to tap, colours, sites they like, their own photos
// (straight from the camera or from the gallery). WishesForm holds the answers and moves between the questions.
// i18n-keys: controller.ecom.showcaseCustom.wishes.*

const SWATCHES = ['#1f2937', '#b91c1c', '#c2410c', '#ca8a04', '#15803d', '#0f766e', '#1d4ed8', '#6d28d9', '#be185d', '#78350f']
const PICTURES = 'image/jpeg,image/png,image/webp'
const styleLook = (s: UiStyle) => ({ display: s.fonts[0][0], body: s.fonts[0][1], ...s.sample, ...s.tokens })
export const badLike = (v: string) => !!v.trim() && !likedPage(v)

function useWords() {
  const t = useTranslations('controller.ecom')
  return { t, w: (k: string, v?: Record<string, string | number>) => t(`showcaseCustom.wishes.${k}`, v) }
}

/** The looks as pictures to tap, up to two. */
export function LooksStep({ siteName, looks, labelledBy, onChange }: { siteName: string; looks: string[]; labelledBy: string; onChange: (l: string[]) => void }) {
  const { t } = useWords()
  const toggle = (id: string) => onChange(looks.includes(id) ? looks.filter(x => x !== id) : looks.length < WISH_LIMITS.looks ? [...looks, id] : looks)
  return (
    <div role="group" aria-labelledby={labelledBy} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {UI_STYLES.map(s => {
        const on = looks.includes(s.id)
        const full = !on && looks.length >= WISH_LIMITS.looks
        return (
          <button key={s.id} type="button" aria-pressed={on} disabled={full} onClick={() => toggle(s.id)}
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
  )
}

/** Colours to tap, up to three, and one of their own. */
export function ColoursStep({ colours, labelledBy, onChange }: { colours: string[]; labelledBy: string; onChange: (c: string[]) => void }) {
  const { w } = useWords()
  const add = (c: string) => onChange(colours.includes(c) || colours.length >= WISH_LIMITS.colours ? colours : [...colours, c.toLowerCase()])
  const drop = (c: string) => onChange(colours.filter(x => x !== c))
  const own = colours.filter(c => !SWATCHES.includes(c))
  // The picker's own "change" comes once, as it closes; React's onChange would add every colour dragged through.
  const picker = useRef<HTMLInputElement>(null)
  const latest = useRef(add)
  useEffect(() => {
    latest.current = add
  })
  useEffect(() => {
    const el = picker.current
    if (!el) return
    const picked = () => latest.current(el.value)
    el.addEventListener('change', picked)
    return () => el.removeEventListener('change', picked)
  }, [])
  return (
    <>
      <div role="group" aria-labelledby={labelledBy} className="flex flex-wrap items-center gap-2">
        {SWATCHES.map(c => {
          const on = colours.includes(c)
          return (
            <button key={c} type="button" aria-label={c} aria-pressed={on} onClick={() => (on ? drop(c) : add(c))}
              className={`h-9 w-9 rounded-full border border-border-default max-md:h-control max-md:w-control ${focusRing} ${on ? 'ring-2 ring-foreground ring-offset-2' : ''}`} style={{ background: c }} />
          )
        })}
        <label title={w('otherColour')} className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-border-default text-foreground-secondary focus-within:ring-2 focus-within:ring-offset-2 max-md:h-control max-md:w-control">
          <Plus className="h-4 w-4" aria-hidden />
          <input ref={picker} type="color" aria-label={w('otherColour')} className="absolute inset-0 cursor-pointer opacity-0" />
        </label>
      </div>
      {own.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {own.map(c => (
            <button key={c} type="button" onClick={() => drop(c)} aria-label={w('remove')}
              className={`inline-flex items-center gap-1.5 rounded-full border border-border-default px-2.5 py-1 text-xs max-md:min-h-control ${focusRing}`}>
              <span className="h-4 w-4 rounded-full" style={{ background: c }} aria-hidden /> <span className="font-mono">{c}</span> <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          ))}
        </div>
      )}
    </>
  )
}

/** Addresses of sites they like, up to three; Enter moves on. */
export function LikesStep({ likes, labelledBy, describedBy, onChange, onEnter }: {
  likes: string[]
  labelledBy: string
  describedBy?: string
  onChange: (l: string[]) => void
  onEnter: () => void
}) {
  const { w } = useWords()
  const enter = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    e.preventDefault()
    onEnter()
  }
  return (
    <>
      <div role="group" aria-labelledby={labelledBy} className="space-y-2">
        {likes.map((l, i) => (
          <div key={i} className="flex items-center gap-2">
            <input dir="ltr" inputMode="url" enterKeyHint="next" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label={w('likeLabel', { n: i + 1 })}
              value={l} maxLength={WISH_LIMITS.url} placeholder={w('likePlaceholder')} aria-invalid={badLike(l)} aria-describedby={describedBy}
              onChange={e => onChange(likes.map((v, j) => (j === i ? e.target.value : v)))} onKeyDown={enter} className={fieldInput} />
            {likes.length > 1 && (
              <button type="button" onClick={() => onChange(likes.filter((_, j) => j !== i))} aria-label={w('remove')} className={`${ghostBtn} shrink-0 px-3`}>
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
        ))}
      </div>
      {likes.length < WISH_LIMITS.likes && (
        <button type="button" onClick={() => onChange([...likes, ''])} className={`${ghostBtn} mt-1 px-2`}>
          <Plus className="h-4 w-4" aria-hidden /> {w('addLike')}
        </button>
      )}
    </>
  )
}

/** Their own photos: one taken now with the camera (phones), or several from the gallery. */
export function PhotosStep({ photos, uploading, labelledBy, onFiles, onRemove }: {
  photos: string[]
  uploading: number
  labelledBy: string
  onFiles: (files: File[]) => void
  onRemove: (url: string) => void
}) {
  const { w } = useWords()
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])]
    e.target.value = ''
    onFiles(files)
  }
  return (
    <>
      {photos.length > 0 && (
        <div role="group" aria-labelledby={labelledBy} className="flex flex-wrap gap-2">
          {photos.map(p => (
            <div key={p} className="relative h-20 w-20 overflow-hidden rounded-xl border border-border-default">
              {/* eslint-disable-next-line @next/next/no-img-element -- a picture of the owner's own upload */}
              <img src={p} alt="" className="h-full w-full object-cover" />
              <button type="button" onClick={() => onRemove(p)} aria-label={w('remove')}
                className={`absolute end-1 top-1 inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white max-md:hit-44 ${focusRing}`}>
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ))}
        </div>
      )}
      {photos.length + uploading < WISH_LIMITS.photos && (
        <div className={`flex flex-wrap gap-2 ${photos.length ? 'mt-3' : ''}`}>
          <button type="button" onClick={() => camera.current?.click()} disabled={uploading > 0} className={`${secondaryBtn} max-md:flex-1 md:hidden`}>
            <Camera className="h-4 w-4" aria-hidden /> {w('takePhoto')}
          </button>
          <button type="button" onClick={() => gallery.current?.click()} disabled={uploading > 0} className={`${secondaryBtn} max-md:flex-1`}>
            <ImagePlus className="h-4 w-4" aria-hidden /> {w('choosePhotos')}
          </button>
        </div>
      )}
      {uploading > 0 && (
        <p role="status" className="mt-2 inline-flex items-center gap-2 text-sm text-foreground-secondary">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {w('uploading')}
        </p>
      )}
      <input ref={camera} type="file" accept={PICTURES} capture="environment" hidden onChange={picked} />
      <input ref={gallery} type="file" accept={PICTURES} multiple hidden onChange={picked} />
    </>
  )
}
