'use client'

// After a save that changed translatable text: asks whether to translate it, free or with AI. Nothing is translated or
// charged until the admin picks one. The save leaves a cookie (lib/i18n/content/prompt.ts).
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LOCALE_INFO, type Locale } from '@jeffi/i18n'
import type { TranslationPanel } from '@/lib/i18n/content/admin'
import { PROMPT_COOKIE, decodePrompt, type PromptItem } from '@/lib/i18n/content/prompt'
import type { TranslationEngine } from '@/lib/i18n/content/queue'
import type { ContentEntityName, FieldLabel } from '@/lib/i18n/content/registry'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton } from '@/components/admin/kit/form'
import { useFieldName } from './names'
import { TRANSLATIONS_CHANGED, inr, outstanding, useRunTranslation } from './run'

type Ask = {
  entity: ContentEntityName
  id: string
  fields: { field: string; label?: FieldLabel }[]
  targets: Locale[]
  ai: boolean
  costInr: number
}

const SHOWN_NAMES = 12

function takeNote(): PromptItem[] {
  const found = document.cookie.split('; ').find(c => c.startsWith(`${PROMPT_COOKIE}=`))
  if (!found) return []
  document.cookie = `${PROMPT_COOKIE}=; path=/; max-age=0; samesite=lax`
  try {
    return decodePrompt(decodeURIComponent(found.slice(PROMPT_COOKIE.length + 1)))
  } catch {
    return []
  }
}

// What of one saved record still needs translating; null when nothing does.
async function look(item: PromptItem): Promise<Ask | null> {
  const res = await api<TranslationPanel>(`/api/admin/translations?entity=${item.entity}&id=${encodeURIComponent(item.id)}`).catch(() => null)
  if (!res?.ok) return null
  const panel = res.data
  const { targets } = panel.locales
  const names = new Set(targets.flatMap(l => outstanding(panel, l, 'free', item.fields).fields))
  if (!names.size) return null
  const fields = panel.fields.filter(f => names.has(f.field)).map(f => ({ field: f.field, label: f.label }))
  const costInr = targets.reduce((sum, l) => sum + outstanding(panel, l, 'ai', [...names]).costInr, 0)
  return { entity: item.entity, id: item.id, fields, targets, ai: panel.ai, costInr }
}

export default function TranslatePrompt() {
  const t = useTranslations('admin.content.translations.prompt')
  const tk = useTranslations('admin.content.backfill.entities')
  const fieldName = useFieldName()
  const run = useRunTranslation()
  const [asks, setAsks] = useState<Ask[]>([])
  const [busy, setBusy] = useState<TranslationEngine | null>(null)
  // One question at a time: a later save's note waits in the cookie.
  const occupied = useRef(false)

  useEffect(() => {
    const check = async () => {
      if (occupied.current) return
      const items = takeNote()
      if (!items.length) return
      occupied.current = true
      const found = (await Promise.all(items.map(look))).filter((a): a is Ask => !!a)
      if (found.length) setAsks(found)
      else occupied.current = false
    }
    void check()
    const timer = setInterval(() => void check(), 1000)
    return () => clearInterval(timer)
  }, [])

  if (!asks.length) return null

  const close = () => {
    setAsks([])
    occupied.current = false
  }
  async function translate(engine: TranslationEngine) {
    setBusy(engine)
    await run(asks.map(a => ({ entity: a.entity, id: a.id, engine, fields: a.fields.map(f => f.field) })))
    setBusy(null)
    window.dispatchEvent(new Event(TRANSLATIONS_CHANGED))
    close()
  }

  const groups = [...new Set(asks.map(a => a.entity))].map(entity => {
    const of = asks.filter(a => a.entity === entity)
    return { entity, records: of.length, names: [...new Set(of.flatMap(a => a.fields.map(f => fieldName(f.field, f.label))))] }
  })
  const languages = [...new Set(asks.flatMap(a => a.targets))].map(l => LOCALE_INFO[l]?.english ?? l).join(', ')
  const cost = asks.reduce((sum, a) => sum + a.costInr, 0)

  return (
    <Dialog
      open
      onClose={() => !busy && close()}
      title={t('title')}
      description={t('languages', { languages })}
      footer={
        <>
          <button type="button" disabled={!!busy} onClick={close} className="control-md font-medium text-foreground-secondary hover:text-foreground disabled:opacity-50">
            {t('later')}
          </button>
          {asks.some(a => a.ai) && (
            <FormButton type="button" variant="secondary" disabled={!!busy} pending={busy === 'ai'} pendingLabel={t('translating')} onClick={() => translate('ai')}>
              {cost > 0 ? t('aiCost', { amount: inr(cost) }) : t('ai')}
            </FormButton>
          )}
          <FormButton type="button" disabled={!!busy} pending={busy === 'free'} pendingLabel={t('translating')} onClick={() => translate('free')}>
            {t('free')}
          </FormButton>
        </>
      }
    >
      {/* i18n-keys: admin.content.backfill.entities.* */}
      <ul className="space-y-3 text-sm">
        {groups.map(g => (
          <li key={g.entity}>
            <p className="font-medium text-foreground">
              {tk(g.entity)}
              {g.records > 1 && ` · ${t('records', { count: g.records })}`}
            </p>
            <p className="text-foreground-muted">
              {g.names.slice(0, SHOWN_NAMES).join(', ')}
              {g.names.length > SHOWN_NAMES && ` ${t('more', { count: g.names.length - SHOWN_NAMES })}`}
            </p>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
