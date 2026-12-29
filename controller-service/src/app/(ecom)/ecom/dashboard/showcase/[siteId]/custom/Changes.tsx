'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, Plus, X } from 'lucide-react'
import { MAX_CHANGE_WISHES } from '@controller/lib/showcase-custom/switch'
import { errorCls, fieldInput, fieldLabel, ghostBtn, primaryBtn } from '../../../../onboard/ui'
import { readChangesDraft, useSaveOnLeave, writeChangesDraft } from './draft'
import StepBar from './StepBar'

// The one round of changes a custom design includes: up to three wishes, sent together. What is typed stays in this
// browser until it is sent; a round that could not be made comes back filled in, to send again or say otherwise.

export default function Changes({ siteId, left, asked, problem, busy, notice, onSend }: {
  siteId: string
  left: number
  asked: string[]
  /** The last round did not happen: it could not be made, or the wishes asked for no change of this page. */
  problem: 'failed' | 'unclear' | null
  busy: boolean
  /** Why the last send did not get through, shown above the button. */
  notice?: ReactNode
  onSend: (wishes: string[]) => void
}) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const [wishes, setWishes] = useState(() => (problem && asked.length ? asked.slice(0, MAX_CHANGE_WISHES) : ['']))
  const [short, setShort] = useState(false)
  const touched = useRef(false)

  useEffect(() => {
    const d = readChangesDraft(siteId)
    if (d) setWishes(d)
  }, [siteId])
  useEffect(() => {
    if (touched.current) writeChangesDraft(siteId, wishes)
  }, [siteId, wishes])
  useSaveOnLeave(() => {
    if (touched.current) writeChangesDraft(siteId, wishes)
  })

  if (left < 1)
    return (
      <div className="space-y-1 text-sm text-foreground-secondary">
        <p>{t('problem.changes_used')}</p>
        {asked.length > 0 && <p className="break-words">{t('changes.asked', { items: asked.join(' · ') })}</p>}
      </div>
    )

  const edit = (f: (w: string[]) => string[]) => {
    touched.current = true
    setWishes(f)
  }

  function send() {
    const list = wishes.map(w => w.trim()).filter(w => w.length >= 3)
    if (!list.length) return setShort(true)
    setShort(false)
    onSend(list)
  }

  return (
    <div className="space-y-3 max-md:[&_textarea]:scroll-mb-24">
      <p className="text-sm text-foreground-secondary">{t('changes.note')}</p>
      {problem && <p className={`${errorCls} break-words text-sm`}>{problem === 'unclear' ? t('changes.unclear') : t('changes.failed')}</p>}
      {wishes.map((w, i) => (
        <div key={i}>
          <label htmlFor={`cc-${i}`} className={fieldLabel}>{t('changes.label', { n: i + 1 })}</label>
          <div className="flex items-start gap-2">
            <textarea id={`cc-${i}`} rows={2} maxLength={300} value={w} placeholder={t('changes.placeholder')} aria-invalid={short && w.trim().length < 3}
              onChange={e => edit(x => x.map((v, j) => (j === i ? e.target.value : v)))} className={fieldInput} />
            {wishes.length > 1 && (
              <button type="button" onClick={() => edit(x => x.filter((_, j) => j !== i))} aria-label={t('wishes.remove')} className={`${ghostBtn} shrink-0 px-3`}>
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
        </div>
      ))}
      {wishes.length < MAX_CHANGE_WISHES && (
        <button type="button" onClick={() => edit(x => [...x, ''])} className={`${ghostBtn} px-2`}>
          <Plus className="h-4 w-4" aria-hidden /> {t('changes.add')}
        </button>
      )}
      {short && <p role="alert" className={`${errorCls} text-sm`}>{t('changes.empty')}</p>}
      {notice}
      <StepBar>
        <button type="button" onClick={send} disabled={busy} className={primaryBtn}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('changes.send')}
        </button>
      </StepBar>
    </div>
  )
}
