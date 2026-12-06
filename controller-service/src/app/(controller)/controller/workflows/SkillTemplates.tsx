'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Download, FilePlus2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { Badge } from '@/components/admin/kit/core'
import { TextInput } from '@/components/admin/kit/form'
import { useOutreachText, type OutreachText } from './outreach-text'
import { GROUPS, templateUse } from './template-groups'

export type Template = {
  slug: string
  title: string
  description: string
  content: string
  audience?: string
  channels?: string[]
  trigger?: { event: string; delayMinutes: number } | null
  toolCount?: number
}

type Translate = (key: string, values?: Record<string, string>) => string

/** "on payment failed, after 2h" */
function triggerPhrase(trigger: NonNullable<Template['trigger']>, tx: Translate, text: OutreachText): string {
  const event = text.trigger(trigger.event).toLowerCase()
  return trigger.delayMinutes > 0 ? tx('outreach.templates.onAfter', { event, delay: text.delay(trigger.delayMinutes) }) : tx('outreach.templates.on', { event })
}

function Row({ t, canWrite, onUse, onDownload }: { t: Template; canWrite: boolean; onUse: (t: Template) => void; onDownload: (t: Template) => void }) {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  return (
    <li className="py-3 flex items-start justify-between gap-2">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-foreground">{t.title}</span>
          {(t.channels ?? []).map(c => (
            <Badge key={c} tone="muted">{text.channel(c)}</Badge>
          ))}
        </div>
        <div className="text-xs text-foreground-muted">{t.description}</div>
        {(t.trigger || t.toolCount != null) && (
          <div className="text-xs text-foreground-muted">
            {[t.trigger ? tx('outreach.templates.trigger', { phrase: triggerPhrase(t.trigger, tx, text) }) : null, t.toolCount != null ? tx('outreach.templates.toolCount', { count: t.toolCount }) : null].filter(Boolean).join(' · ')}
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <IconButton icon={FilePlus2} label={tx('outreach.templates.use', { title: t.title })} disabled={!canWrite} onClick={() => onUse(t)} />
        <IconButton icon={Download} label={tx('outreach.templates.download', { title: t.title })} onClick={() => onDownload(t)} />
      </div>
    </li>
  )
}

const haystack = (t: Template, tx: Translate, text: OutreachText) =>
  [t.title, t.slug, t.description, text.templateUse(templateUse(t)), ...(t.channels ?? []).map(text.channel), t.trigger ? triggerPhrase(t.trigger, tx, text) : ''].join(' ').toLowerCase()

/** The built-in templates by audience and use, filtered as you type in the search field. */
export default function SkillTemplates({ templates, canWrite, onUse, onDownload }: { templates: Template[]; canWrite: boolean; onUse: (t: Template) => void; onDownload: (t: Template) => void }) {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const [q, setQ] = useState('')
  // A template whose audience has no group (the parked shopper ones) is not offered.
  const offered = useMemo(() => templates.filter(t => GROUPS.some(g => g.audience === (t.audience ?? 'lead'))), [templates])
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return offered.filter(t => words.every(w => haystack(t, tx, text).includes(w)))
  }, [offered, q, tx, text])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{tx('outreach.templates.title')}</h3>
        <TextInput type="search" aria-label={tx('outreach.templates.search')} placeholder={tx('outreach.templates.search')} className="w-full sm:w-64" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {!offered.length ? (
        <p className="text-sm text-foreground-muted">{tx('outreach.templates.none')}</p>
      ) : !shown.length ? (
        <p className="text-sm text-foreground-muted">{tx('outreach.templates.noMatch', { query: q.trim() })}</p>
      ) : (
        GROUPS.map(g => {
          const inGroup = shown.filter(t => (t.audience ?? 'lead') === g.audience)
          if (!inGroup.length) return null
          return (
            <section key={g.audience} className="space-y-2">
              {/* i18n-keys: controller.console.outreach.audienceGroup.* */}
              <h4 className="text-sm font-semibold text-foreground">{tx.has(`outreach.audienceGroup.${g.audience}`) ? tx(`outreach.audienceGroup.${g.audience}`) : g.label}</h4>
              {g.uses.map(u => {
                const rows = inGroup.filter(t => templateUse(t) === u)
                if (!rows.length) return null
                return (
                  <div key={u}>
                    <div className="text-xs font-medium text-foreground-muted">{text.templateUse(u)}</div>
                    <ul className="divide-y divide-border-default/60">
                      {rows.map(t => (
                        <Row key={t.slug} t={t} canWrite={canWrite} onUse={onUse} onDownload={onDownload} />
                      ))}
                    </ul>
                  </div>
                )
              })}
            </section>
          )
        })
      )}
    </div>
  )
}
