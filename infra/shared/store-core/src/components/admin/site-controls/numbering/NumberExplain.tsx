'use client'

import { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Info } from 'lucide-react'
import type { ExplainedPart, Explanation, NumberKind } from '@jeffi/api-contracts'
import { FormField, TextInput } from '@/components/admin/kit/form'
import { Dialog } from '@/components/admin/kit/dialog'
import Ltr from '@/components/ui/Ltr'

interface Answer {
  explanations: Explanation[]
  found: { kind: NumberKind; href: string | null }[]
  names: { supplier?: string; warehouse?: string }
}

async function ask(n: string): Promise<Answer | null> {
  const res = await fetch(`/api/admin/numbering/explain?n=${encodeURIComponent(n)}`).catch(() => null)
  return res?.ok ? res.json() : null
}

function useAnswer(n: string, enabled = true) {
  const [answer, setAnswer] = useState<Answer | null>(null)
  useEffect(() => {
    if (!enabled || !n.trim()) return setAnswer(null)
    let live = true
    const timer = setTimeout(() => ask(n).then(a => live && setAnswer(a)), 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [n, enabled])
  return answer
}

// i18n-keys: admin.core.siteControls.numbers.values.*
const VALUES = ['online', 'app', 'counter', 'business', 'whatsapp', 'email', 'prepaid', 'cod', 'credit', 'retail', 'guest']

function partText(t: ReturnType<typeof useTranslations>, p: ExplainedPart, names: Answer['names']): string {
  const k = 'siteControls.numbers.part'
  switch (p.type) {
    case 'text': return t(`${k}.text`)
    case 'random': return t(`${k}.random`)
    case 'counter': return t(`${k}.counter`, { value: p.value })
    case 'fact': {
      const fact = t(`siteControls.numbers.facts.${p.fact}`)
      if (p.value == null) return t(`${k}.unknown`, { fact })
      const named = p.fact === 'supplier' ? names.supplier : p.fact === 'warehouse' ? names.warehouse : undefined
      const value = named ?? (typeof p.value === 'string' && VALUES.includes(p.value) ? t(`siteControls.numbers.values.${p.value}`) : String(p.value))
      return t(`${k}.fact`, { fact, value })
    }
    default: return t(`${k}.${p.type}`, { value: String(p.value) })
  }
}

/** The parts of a number, one per line, and a link to the entry when the admin may open it. */
export function Explained({ answer }: { answer: Answer | null }) {
  const t = useTranslations('admin.core')
  if (!answer) return null
  if (!answer.explanations.length) return <p className="text-sm text-foreground-muted">{t('siteControls.numbers.explainNone')}</p>
  return (
    <div className="space-y-3">
      {answer.explanations.slice(0, 3).map((e, i) => {
        const link = answer.found.find(f => f.kind === e.kind)?.href
        return (
          <div key={i}>
            <p className="text-xs text-foreground-muted">
              {t(`siteControls.numbers.kinds.${e.kind}`)} · {t(`siteControls.numbers.source.${e.source}`)}
              {link && (
                <>
                  {' · '}
                  <Link href={link} className="text-brand-600 hover:underline">{t('siteControls.numbers.open')}</Link>
                </>
              )}
            </p>
            <ul className="mt-1 space-y-0.5 text-sm">
              {e.parts.map((p, k) => (
                <li key={k} className="flex gap-2">
                  <Ltr className="min-w-[4.5rem] font-mono text-foreground">{p.text}</Ltr>
                  <span className="text-foreground-muted">{partText(t, p, answer.names)}</span>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

/** "What does this number say?": a field that reads any typed number part by part. */
export function NumberExplainer() {
  const t = useTranslations('admin.core')
  const id = useId()
  const [n, setN] = useState('')
  const answer = useAnswer(n)
  return (
    <div className="space-y-3">
      <FormField label={t('siteControls.numbers.explainTitle')} htmlFor={id}>
        <TextInput id={id} dir="ltr" value={n} maxLength={60} placeholder={t('siteControls.numbers.explainPlaceholder')} onChange={e => setN(e.target.value)} />
      </FormField>
      <Explained answer={answer} />
    </div>
  )
}

/** A small button beside a number on a detail page that opens what the number says. */
export function NumberExplainButton({ number }: { number: string }) {
  const t = useTranslations('admin.core')
  const [open, setOpen] = useState(false)
  const answer = useAnswer(number, open)
  if (!number) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('siteControls.numbers.explainButton')}
        title={t('siteControls.numbers.explainButton')}
        className="inline-flex h-control w-control shrink-0 items-center justify-center rounded-md align-middle text-foreground-muted hover:bg-surface-muted"
      >
        <Info className="h-4 w-4" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} size="sm" title={<Ltr>{number}</Ltr>} description={t('siteControls.numbers.explainTitle')}>
        {answer ? <Explained answer={answer} /> : <p className="text-sm text-foreground-muted">{t('siteControls.numbers.reading')}</p>}
      </Dialog>
    </>
  )
}
