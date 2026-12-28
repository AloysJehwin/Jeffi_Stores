'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ArrowRight, Loader2, Sparkles } from 'lucide-react'
import { ChoiceChips } from '../../_ui'
import { errorCls, fieldInput, ghostBtn, primaryBtn, secondaryBtn } from '../ui'
import { StylePicker } from './StylePreview'
import type { StudioAnswers } from '@/lib/site/studio/types'

// The brief: five short questions, one at a time, each with "Help me answer" (an AI suggestion the owner can edit)
// and, where it is optional, "Skip".

export type BriefKey = 'sell' | 'audience' | 'mood' | 'uiStyle' | 'references' | 'notes'
type Key = BriefKey

/** Wording for another kind of site (a Showcase's): per question, and the finish button. */
export type BriefCopy = Partial<Record<Key, { title?: string; hint?: string; placeholder?: string }>> & { finish?: string; finishing?: string }

// The words are studio.brief.questions.<key>: title, hint and, where `example`, placeholder.
const ALL: { key: Key; example?: boolean; optional?: boolean; help?: boolean }[] = [
  { key: 'sell', example: true, help: true },
  { key: 'audience', example: true, optional: true, help: true },
  { key: 'mood', example: true, optional: true, help: true },
  { key: 'uiStyle', optional: true },
  { key: 'references', optional: true },
  { key: 'notes', example: true, optional: true, help: true },
]

// The English words are what the answer stores and the AI reads; the chips show them translated.
// i18n-keys: controller.ecom.studio.brief.moods.*
// i18n-keys: controller.ecom.studio.brief.questions.*
const MOOD_KEYS: Record<string, string> = {
  'Warm & festive': 'warmFestive',
  'Minimal & modern': 'minimalModern',
  'Bold & playful': 'boldPlayful',
  Luxurious: 'luxurious',
  'Earthy & natural': 'earthyNatural',
  'Clean & techy': 'cleanTechy',
  Traditional: 'traditional',
  Youthful: 'youthful',
}
const MOODS = Object.keys(MOOD_KEYS)
const HTTPS_URL = /^https:\/\/[^\s/$.?#][^\s]*$/i

export default function BriefStep({
  answers,
  logoUrl,
  storeName,
  onSave,
  onHelp,
  onFinish,
  finishing,
  copy,
}: {
  answers: Partial<StudioAnswers>
  logoUrl: string | null
  storeName: string
  onSave: (a: Partial<StudioAnswers>) => void
  onHelp: (key: Key, a: Partial<StudioAnswers>) => Promise<string | null>
  onFinish: (a: Partial<StudioAnswers>) => void
  finishing: boolean
  copy?: BriefCopy
}) {
  const t = useTranslations('controller.ecom')
  const asked = ALL.map(x => ({
    ...x,
    title: t(`studio.brief.questions.${x.key}.title`),
    hint: t(`studio.brief.questions.${x.key}.hint`),
    placeholder: x.example ? t(`studio.brief.questions.${x.key}.placeholder`) : undefined,
  }))
  const QUESTIONS = copy ? asked.map(x => ({ ...x, ...copy[x.key] })) : asked
  const [i, setI] = useState(0)
  const [a, setA] = useState<Partial<StudioAnswers>>(() => ({ ...answers, references: [0, 1, 2].map(n => answers.references?.[n] ?? '') }))
  const [helping, setHelping] = useState(false)
  const q = QUESTIONS[i]
  const last = i === QUESTIONS.length - 1
  const refs = (a.references ?? []).map(r => r.trim())
  const refsOk = refs.every(r => !r || HTTPS_URL.test(r))
  const moodWords = (a.mood ?? '').split(/,\s*/).filter(Boolean)
  const value = (k: Key) => (k === 'references' || k === 'uiStyle' ? '' : String(a[k] ?? ''))
  const clean = (x: Partial<StudioAnswers>) => ({ ...x, references: (x.references ?? []).map(r => r.trim()).filter(Boolean) })
  const canNext = q.key === 'sell' ? value('sell').trim().length >= 3 : q.key === 'references' ? refsOk : true

  const go = (to: number) => {
    onSave(clean(a))
    setI(to)
  }
  const help = async () => {
    setHelping(true)
    const s = await onHelp(q.key, clean(a))
    setHelping(false)
    if (s) setA(x => ({ ...x, [q.key]: s }))
  }

  return (
    <div>
      <div className="mb-5 flex items-center gap-1.5" aria-hidden>
        {QUESTIONS.map((x, n) => (
          <span key={x.key} className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--org-sand-deep)]">
            <span className={`block h-full origin-left rtl:origin-right bg-gradient-to-r rtl:bg-gradient-to-l from-[var(--org-burgundy)] to-[var(--org-gold)] transition-transform duration-500 ${n <= i ? 'scale-x-100' : 'scale-x-0'}`} />
          </span>
        ))}
      </div>
      <div className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">
        {t('studio.brief.progress', { current: i + 1, total: QUESTIONS.length })}
        {q.optional && <span className="ms-2 normal-case tracking-normal font-normal">{t('studio.brief.optional')}</span>}
      </div>
      <div key={q.key} className="motion-safe:animate-fade-in-up">
        <label htmlFor={`studio-q-${q.key}`} className="mt-1 block break-words font-display text-2xl font-black text-foreground">
          {q.title}
        </label>
        <p className="mt-1 text-sm text-foreground-secondary">{q.hint}</p>

        <div className="mt-4">
          {q.key === 'uiStyle' ? (
            <StylePicker value={a.uiStyle ?? null} onChange={id => setA(x => ({ ...x, uiStyle: id }))} storeName={a.storeName || storeName} />
          ) : q.key === 'references' ? (
            <div className="space-y-2">
              {[0, 1, 2].map(n => (
                <input
                  key={n}
                  id={n === 0 ? 'studio-q-references' : undefined}
                  type="url"
                  inputMode="url"
                  aria-label={t('studio.brief.siteLabel', { number: n + 1 })}
                  className={fieldInput}
                  // i18n-ignore
                  placeholder="https://"
                  value={a.references?.[n] ?? ''}
                  onChange={e => setA(x => ({ ...x, references: [0, 1, 2].map(m => (m === n ? e.target.value : x.references?.[m] ?? '')) }))}
                />
              ))}
              {!refsOk && <p className={`text-xs ${errorCls}`}>{t('studio.brief.httpsError')}</p>}
            </div>
          ) : (
            <>
              {q.key === 'mood' && (
                <ChoiceChips
                  multiple
                  ariaLabel={t('studio.brief.moodLabel')}
                  className="mb-3"
                  value={MOODS.filter(m => moodWords.includes(m))}
                  onChange={picked => setA(x => ({ ...x, mood: [...picked, ...moodWords.filter(w => !MOODS.includes(w))].join(', ') }))}
                  options={MOODS.map(m => ({ value: m, label: t(`studio.brief.moods.${MOOD_KEYS[m]}`) }))}
                />
              )}
              <textarea
                id={`studio-q-${q.key}`}
                className={`${fieldInput} min-h-24`}
                maxLength={q.key === 'sell' ? 1200 : 400}
                placeholder={q.placeholder}
                value={value(q.key)}
                onChange={e => setA(x => ({ ...x, [q.key]: e.target.value }))}
              />
            </>
          )}
          {q.key === 'notes' && logoUrl && (
            <div className="org-chrome mt-3 flex items-center gap-3 rounded-xl px-3 py-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logoUrl} alt={t('studio.brief.logoAlt')} className="h-9 w-9 shrink-0 rounded-lg bg-white object-contain p-1" />
              <span className="min-w-0 text-xs text-foreground-secondary">{t('studio.brief.logoNote')}</span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {q.help && (
          <button type="button" onClick={help} disabled={helping || finishing} className={secondaryBtn}>
            {helping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {helping ? t('studio.brief.thinking') : t('studio.brief.help')}
          </button>
        )}
        {q.optional && !last && (
          <button type="button" onClick={() => go(i + 1)} disabled={finishing} className={ghostBtn}>
            {t('studio.brief.skip')}
          </button>
        )}
        <div className="ms-auto flex max-w-full items-center gap-2">
          {i > 0 && (
            <button type="button" onClick={() => go(i - 1)} disabled={finishing} className={ghostBtn} aria-label={t('studio.brief.previous')}>
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          {last ? (
            <button type="button" onClick={() => onFinish(clean(a))} disabled={finishing || !refsOk || value('sell').trim().length < 3} className={primaryBtn}>
              {finishing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {finishing ? (copy?.finishing ?? t('studio.brief.planning')) : (copy?.finish ?? t('studio.brief.plan'))}
              {!finishing && <ArrowRight className="h-4 w-4" />}
            </button>
          ) : (
            <button type="button" onClick={() => go(i + 1)} disabled={!canNext} className={primaryBtn}>
              {t('studio.brief.next')} <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      {finishing && <p className="mt-3 text-xs text-foreground-muted">{t('studio.brief.finishingNote')}</p>}
    </div>
  )
}
