'use client'

import { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ArrowUpRight, Hash } from 'lucide-react'
import type { ExplainedPart, Explanation, NumberKind } from '@jeffi/api-contracts'
import type { Formatters } from '@jeffi/i18n'
import { Badge } from '@/components/admin/kit/core'
import { Fact, Facts } from '@/components/admin/kit/facts'
import { FormField, TextInput } from '@/components/admin/kit/form'
import { Dialog } from '@/components/admin/kit/dialog'
import Ltr from '@/components/ui/Ltr'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { ap } from '@/lib/shared/admin-path'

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

/** What a part says, dates and times as the store writes them. A printed date or time is the store's own already: only `madeAt` is a moment. */
function partText(t: ReturnType<typeof useTranslations>, fmt: Formatters, p: ExplainedPart, names: Answer['names']): string {
  const k = 'siteControls.numbers.part'
  const labelled = (fact: string, value: string) => t(`${k}.fact`, { fact, value })
  switch (p.type) {
    case 'text': return t(`${k}.text`)
    case 'random': return t(`${k}.random`)
    case 'replacementOf': return t(`${k}.replacementOf`)
    case 'counter': return t(`${k}.counter`, { value: p.value })
    case 'madeAt': return t(`${k}.madeAt`, { value: fmt.dateTime(p.value) })
    case 'date': {
      const monthOnly = p.value.length === 7
      return t(`${k}.date`, { value: (monthOnly ? fmt.date(`${p.value}-01`, { month: 'short', year: 'numeric' }) : fmt.date(p.value)) || p.value })
    }
    case 'time': {
      const seconds = p.value.length > 5
      const shown = fmt.date(`2000-01-01T${p.value}Z`, { hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), timeZone: 'UTC' })
      return t(`${k}.time`, { value: shown || p.value })
    }
    case 'month':
      return labelled(t('siteControls.numbers.block.month'), fmt.date(`2000-${String(p.value).padStart(2, '0')}-01`, { month: 'long' }) || String(p.value))
    case 'fact': {
      const fact = t(`siteControls.numbers.facts.${p.fact}`)
      if (p.value == null) return t(`${k}.unknown`, { fact })
      const named = p.fact === 'supplier' ? names.supplier : p.fact === 'warehouse' ? names.warehouse : undefined
      const value = named ?? (typeof p.value === 'string' && VALUES.includes(p.value) ? t(`siteControls.numbers.values.${p.value}`) : String(p.value))
      return labelled(fact, value)
    }
    default: return t(`${k}.${p.type}`, { value: String(p.value) })
  }
}

/** What a number says: its kind and format with a link to the entry when the admin may open it, then one line per part, the part at the start and what it says at the end. */
export function Explained({ answer, onOpen }: { answer: Answer | null; onOpen?: () => void }) {
  const t = useTranslations('admin.core')
  const fmt = useStoreFormatters()
  if (!answer) return null
  if (!answer.explanations.length) return <p className="text-sm text-foreground-muted">{t('siteControls.numbers.explainNone')}</p>
  return (
    <div className="space-y-5">
      {answer.explanations.slice(0, 3).map((e, i) => {
        const link = answer.found.find(f => f.kind === e.kind)?.href
        return (
          <div key={i} className="space-y-3">
            <div className="flex min-h-control items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-foreground">{t(`siteControls.numbers.kinds.${e.kind}`)}</span>
                <Badge tone={e.source === 'current' ? 'blue' : 'muted'}>{t(`siteControls.numbers.source.${e.source}`)}</Badge>
              </div>
              {link && (
                <Link href={ap(link)} onClick={onOpen} className="control-sm shrink-0 border border-border-default bg-surface-elevated font-medium text-foreground hover:bg-surface-secondary">
                  {t('siteControls.numbers.open')}
                  <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
                </Link>
              )}
            </div>
            <Facts>
              {e.parts.map((p, k) => (
                <Fact key={k} label={<Ltr className="break-all font-mono text-foreground">{p.text}</Ltr>} value={partText(t, fmt, p, answer.names)} />
              ))}
            </Facts>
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
      <FormField label={t('siteControls.numbers.explainPlaceholder')} htmlFor={id}>
        <TextInput id={id} dir="ltr" value={n} maxLength={60} onChange={e => setN(e.target.value)} />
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
        className="control-md control-icon shrink-0 border border-border-default bg-surface-elevated text-foreground-muted hover:bg-surface-secondary hover:text-foreground"
      >
        <Hash className="h-4 w-4" aria-hidden />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={<Ltr>{number}</Ltr>} description={t('siteControls.numbers.explainTitle')}>
        {answer ? <Explained answer={answer} onOpen={() => setOpen(false)} /> : <p className="text-sm text-foreground-muted">{t('siteControls.numbers.reading')}</p>}
      </Dialog>
    </>
  )
}
