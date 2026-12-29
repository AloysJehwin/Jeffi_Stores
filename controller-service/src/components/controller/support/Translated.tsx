'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { languageName } from '@/components/chat/format'
import { classifyText } from '@/lib/support/lang-detect'

/** A message of theirs in the member's chat language, its original one tap away; as it is when there's no translation. */
export default function Translated({ text, translation, className }: { text: string; translation?: string; className: string }) {
  const t = useTranslations('ui.chat.bubble')
  const locale = useLocale()
  const [original, setOriginal] = useState(false)
  if (!translation) return <p dir="auto" className={className}>{text}</p>
  return (
    <>
      <p dir="auto" className={className}>{original ? text : translation}</p>
      <button type="button" onClick={() => setOriginal(v => !v)} aria-pressed={original} className="mt-0.5 block text-start text-[11px] text-foreground-muted hover:underline">
        {original ? t('showTranslation') : t('translatedFrom', { language: languageName(classifyText(text).lang ?? 'en', locale) })}
      </button>
    </>
  )
}
