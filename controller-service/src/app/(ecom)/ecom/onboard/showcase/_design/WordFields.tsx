'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, Sparkles, Undo2 } from 'lucide-react'
import { wordSpec, type WordKey } from '@/lib/showcase/words'
import type { ShowcaseDesignState } from '@/lib/site/themes/showcase/state'
import { fieldInput, fieldLabel, secondaryBtn } from '../../ui'

// The page's words as fields, by section, each saved when the field is left. "Write it for me" writes them all from
// the business's details in one go (the only AI here, from the site's budget); a word clicked in the preview is
// opened here.

/** A word's field label: what it is, from its key (why1_title → "Point 1: heading"). */
export function fieldOf(key: WordKey): { id: string; n?: number } {
  if (['eyebrow', 'headline', 'lead', 'cta', 'cta2'].includes(key)) return { id: key }
  if (key === 'footer_line') return { id: 'footer' }
  const m = /^(why|step)(\d)_(title|text)$/.exec(key)
  if (m) return { id: `${m[1] === 'why' ? 'point' : 'step'}${m[3] === 'title' ? 'Title' : 'Text'}`, n: Number(m[2]) }
  if (key.endsWith('_title')) return { id: 'title' }
  if (key.endsWith('_lead')) return { id: 'intro' }
  return { id: 'text' }
}

function WordField({ word, value, neutral, busy, onSave }: { word: WordKey; value: string; neutral: boolean; busy: boolean; onSave: (key: WordKey, text: string) => void }) {
  const t = useTranslations('controller.ecom')
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const spec = wordSpec(word)
  if (!spec) return null
  const f = fieldOf(word)
  const id = `word-${word}`
  const leave = () => {
    const next = text.trim()
    if (next && next !== value) onSave(word, next)
    else setText(value)
  }
  const common = { id, value: text, maxLength: spec.max, disabled: busy, onChange: (e: { target: { value: string } }) => setText(e.target.value), onBlur: leave, 'data-word-field': word, className: fieldInput }
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className={`${fieldLabel} min-w-0`}>
          {/* i18n-keys: controller.ecom.showcase.design.fields.* */}
          {t(`showcase.design.fields.${f.id}`, { n: f.n ?? 1 })}
        </label>
        {neutral && <span className="shrink-0 text-xs text-foreground-muted">{t('showcase.design.neutral')}</span>}
      </div>
      {spec.kind === 'text' ? <textarea {...common} rows={spec.max > 200 ? 5 : 3} /> : <input type="text" {...common} />}
    </div>
  )
}

export default function WordFields({
  state,
  busy,
  writing,
  focus,
  onFocused,
  onSave,
  onWrite,
  onUndo,
}: {
  state: ShowcaseDesignState
  busy: boolean
  writing: boolean
  /** A word clicked in the preview: its field takes the focus. */
  focus: string | null
  onFocused: () => void
  onSave: (key: WordKey, text: string) => void
  onWrite: (notes: string) => void
  /** Takes the last text change back; none when there is nothing to take back. */
  onUndo?: () => void
}) {
  const t = useTranslations('controller.ecom')
  const [notes, setNotes] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const written = new Set(state.written)
  // A word two sections show is a field once, under the first.
  const seen = new Set<WordKey>()
  const groups = state.sections
    .filter(s => !s.hidden)
    .map(s => ({ s, words: s.words.filter(k => !seen.has(k) && !!seen.add(k)) }))
    .filter(g => g.words.length)

  useEffect(() => {
    if (!focus) return
    const el = /^[a-z0-9_]+$/.test(focus) ? box.current?.querySelector<HTMLElement>(`[data-word-field="${focus}"]`) : null
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el?.focus({ preventScroll: true })
    onFocused()
  }, [focus, onFocused])

  return (
    <div ref={box} className="space-y-6">
      {(state.live || onUndo) && (
        <div className="flex flex-wrap items-center gap-2">
          {state.live && <p className="min-w-0 flex-1 text-xs text-foreground-secondary">{t('showcase.design.textsLive')}</p>}
          {onUndo && (
            <button type="button" disabled={busy} onClick={onUndo} className={`${secondaryBtn} ms-auto`}>
              <Undo2 className="h-4 w-4" /> {t('showcase.design.undo')}
            </button>
          )}
        </div>
      )}
      {state.ai && (
        <section aria-labelledby="design-write" className="rounded-2xl bg-surface-secondary p-4">
          <h3 id="design-write" className="text-sm font-semibold text-foreground">
            {t('showcase.design.write')}
          </h3>
          <p className="mt-1 text-xs text-foreground-secondary">{t('showcase.design.writeHint')}</p>
          <label htmlFor="design-notes" className={`${fieldLabel} mt-3`}>
            {t('showcase.design.writeNotes')}
          </label>
          <textarea id="design-notes" value={notes} maxLength={500} rows={2} disabled={busy} onChange={e => setNotes(e.target.value)} className={fieldInput} />
          <button type="button" disabled={busy} onClick={() => onWrite(notes)} className={`${secondaryBtn} mt-3 max-sm:w-full`}>
            {writing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {writing ? t('showcase.design.writing') : t('showcase.design.write')}
          </button>
        </section>
      )}
      {groups.map(({ s, words }) => (
        <fieldset key={s.block} className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">{t(`showcase.design.kinds.${s.kind}`)}</legend>
          {words.map(k => (
            <WordField key={k} word={k} value={state.words[k] ?? ''} neutral={!written.has(k)} busy={busy} onSave={onSave} />
          ))}
        </fieldset>
      ))}
    </div>
  )
}
