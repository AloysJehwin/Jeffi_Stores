'use client'

import { useMemo, useState } from 'react'
import { Download, FilePlus2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { Badge } from '@/components/admin/kit/core'
import { TextInput } from '@/components/admin/kit/form'
import { CHANNEL_LABEL, TRIGGER_LABEL } from './shared'
import { delayText, GROUPS, templateUse, USE_LABEL } from './template-groups'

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

/** "on payment failed, after 2h" */
export function triggerPhrase(t: NonNullable<Template['trigger']>): string {
  const on = `on ${(TRIGGER_LABEL[t.event] ?? t.event).toLowerCase()}`
  return t.delayMinutes > 0 ? `${on}, after ${delayText(t.delayMinutes)}` : on
}

function Row({ t, canWrite, onUse, onDownload }: { t: Template; canWrite: boolean; onUse: (t: Template) => void; onDownload: (t: Template) => void }) {
  return (
    <li className="py-3 flex items-start justify-between gap-2">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-foreground">{t.title}</span>
          {(t.channels ?? []).map(c => (
            <Badge key={c} tone="muted">{CHANNEL_LABEL[c] ?? c}</Badge>
          ))}
        </div>
        <div className="text-xs text-foreground-muted">{t.description}</div>
        {(t.trigger || t.toolCount != null) && (
          <div className="text-xs text-foreground-muted">
            {[t.trigger ? `Trigger: ${triggerPhrase(t.trigger)}` : null, t.toolCount != null ? `${t.toolCount} ${t.toolCount === 1 ? 'tool' : 'tools'}` : null].filter(Boolean).join(' · ')}
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <IconButton icon={FilePlus2} size="sm" label={`Use ${t.title} as a starting point`} disabled={!canWrite} onClick={() => onUse(t)} />
        <IconButton icon={Download} size="sm" label={`Download ${t.title}`} onClick={() => onDownload(t)} />
      </div>
    </li>
  )
}

const haystack = (t: Template) =>
  [t.title, t.slug, t.description, USE_LABEL[templateUse(t)], ...(t.channels ?? []).map(c => CHANNEL_LABEL[c] ?? c), t.trigger ? triggerPhrase(t.trigger) : ''].join(' ').toLowerCase()

/** The built-in templates by audience and use, filtered as you type in the search field. */
export default function SkillTemplates({ templates, canWrite, onUse, onDownload }: { templates: Template[]; canWrite: boolean; onUse: (t: Template) => void; onDownload: (t: Template) => void }) {
  const [q, setQ] = useState('')
  // A template whose audience has no group (the parked shopper ones) is not offered.
  const offered = useMemo(() => templates.filter(t => GROUPS.some(g => g.audience === (t.audience ?? 'lead'))), [templates])
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return offered.filter(t => words.every(w => haystack(t).includes(w)))
  }, [offered, q])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">Templates</h3>
        <TextInput type="search" aria-label="Search templates" placeholder="Search templates" className="w-full sm:w-64" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {!offered.length ? (
        <p className="text-sm text-foreground-muted">No templates available.</p>
      ) : !shown.length ? (
        <p className="text-sm text-foreground-muted">{`No templates match "${q.trim()}".`}</p>
      ) : (
        GROUPS.map(g => {
          const inGroup = shown.filter(t => (t.audience ?? 'lead') === g.audience)
          if (!inGroup.length) return null
          return (
            <section key={g.audience} className="space-y-2">
              <h4 className="text-sm font-semibold text-foreground">{g.label}</h4>
              {g.uses.map(u => {
                const rows = inGroup.filter(t => templateUse(t) === u)
                if (!rows.length) return null
                return (
                  <div key={u}>
                    <div className="text-xs font-medium text-foreground-muted">{USE_LABEL[u]}</div>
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
