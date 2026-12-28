'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, Plus, X } from 'lucide-react'
import { MAX_CHANGE_WISHES } from '@controller/lib/showcase-custom/switch'
import { errorCls, fieldInput, fieldLabel, ghostBtn, primaryBtn } from '../../../../onboard/ui'

// The one round of changes a custom design includes: up to three wishes, sent together.

export default function Changes({ left, asked, problem, busy, onSend }: {
  left: number
  asked: string[]
  /** The last round did not happen: it could not be made, or the wishes asked for no change of this page. */
  problem: 'failed' | 'unclear' | null
  busy: boolean
  onSend: (wishes: string[]) => void
}) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const [wishes, setWishes] = useState([''])
  const [short, setShort] = useState(false)
  if (left < 1)
    return (
      <div className="space-y-1 text-sm text-foreground-secondary">
        <p>{t('problem.changes_used')}</p>
        {asked.length > 0 && <p className="break-words">{t('changes.asked', { items: asked.join(' · ') })}</p>}
      </div>
    )

  function send() {
    const list = wishes.map(w => w.trim()).filter(w => w.length >= 3)
    if (!list.length) return setShort(true)
    setShort(false)
    onSend(list)
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-foreground-secondary">{t('changes.note')}</p>
      {problem && <p className={`${errorCls} text-sm`}>{problem === 'unclear' ? t('changes.unclear') : t('changes.failed')}</p>}
      {wishes.map((w, i) => (
        <div key={i}>
          <label htmlFor={`cc-${i}`} className={fieldLabel}>{t('changes.label', { n: i + 1 })}</label>
          <div className="flex items-start gap-2">
            <textarea id={`cc-${i}`} rows={2} maxLength={300} value={w} placeholder={t('changes.placeholder')} onChange={e => setWishes(x => x.map((v, j) => (j === i ? e.target.value : v)))} className={fieldInput} />
            {wishes.length > 1 && (
              <button type="button" onClick={() => setWishes(x => x.filter((_, j) => j !== i))} aria-label={t('wishes.remove')} className={`${ghostBtn} shrink-0 px-3`}>
                <X className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
        </div>
      ))}
      {short && <p role="alert" className={`${errorCls} text-sm`}>{t('changes.empty')}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {wishes.length < MAX_CHANGE_WISHES ? (
          <button type="button" onClick={() => setWishes(x => [...x, ''])} className={`${ghostBtn} px-2`}>
            <Plus className="h-4 w-4" aria-hidden /> {t('changes.add')}
          </button>
        ) : <span />}
        <button type="button" onClick={send} disabled={busy} className={primaryBtn}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('changes.send')}
        </button>
      </div>
    </div>
  )
}
