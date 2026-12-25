'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, Badge } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import Toggle from '@/components/ui/Toggle'
import type { SkillMeta } from '@controller/lib/outreach/agent/types'
import { API, EFFECT_TONE, GROUP_LABEL, readToolsForm, writeToolsList } from './shared'
import { useOutreachText } from './outreach-text'

export type CatalogTool = { name: string; description: string; channels: string[]; effect: string; mandatory: boolean; group: string }

let catalogCache: Promise<CatalogTool[] | null> | null = null

/** The tool catalog, fetched once per page load. */
export function useToolCatalog() {
  const tx = useTranslations('controller.console')
  const [tools, setTools] = useState<CatalogTool[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    if (!catalogCache) catalogCache = api<{ tools: CatalogTool[] }>(`${API}/catalog`).then(({ ok, data }) => (ok ? data.tools : null))
    catalogCache.then(t => {
      if (!live) return
      if (t) setTools(t)
      else {
        catalogCache = null
        setError(tx('outreach.agentPanels.catalogFailed'))
      }
    })
    return () => {
      live = false
    }
  }, [tx])
  return { tools, error }
}

const Muted = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-foreground-muted">{children}</p>

export function InputsPanel({ meta }: { meta: SkillMeta }) {
  const tx = useTranslations('controller.console')
  const entries = Object.entries(meta.inputs ?? {})
  return (
    <Card title={tx('outreach.agentPanels.inputs')} hint={tx('outreach.agentPanels.inputsHint')}>
      {!entries.length ? (
        <Muted>{tx('outreach.agentPanels.noInputs')}</Muted>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-start text-xs text-foreground-muted border-b border-border-default [&>th]:font-medium">
                <th className="py-1.5 pe-3">{tx('outreach.agentPanels.name')}</th>
                <th className="py-1.5 pe-3">{tx('outreach.agentPanels.type')}</th>
                <th className="py-1.5 pe-3">{tx('outreach.agentPanels.required')}</th>
                <th className="py-1.5 pe-3">{tx('outreach.agentPanels.role')}</th>
                <th className="py-1.5">{tx('outreach.agentPanels.description')}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(([name, s]) => (
                <tr key={name} className="border-t border-border-default/60 align-top">
                  <td className="py-1.5 pe-3 font-mono text-xs whitespace-nowrap">{name}</td>
                  <td className="py-1.5 pe-3 text-xs">
                    {s.type}
                    {s.enum?.length ? <span className="text-foreground-muted">{` (${s.enum.join(' | ')})`}</span> : null}
                  </td>
                  <td className="py-1.5 pe-3">{s.required ? <Badge tone="blue">{tx('outreach.agentPanels.required')}</Badge> : <span className="text-xs text-foreground-muted">{tx('outreach.agentPanels.optional')}</span>}</td>
                  <td className="py-1.5 pe-3 text-xs">{s.role ?? '-'}</td>
                  <td className="py-1.5 text-xs text-foreground-muted">{s.description || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

export function TriggerPanel({ meta }: { meta: SkillMeta }) {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const t = meta.trigger
  const when = Object.entries(t?.when ?? {})
  const rows: [string, React.ReactNode][] = [
    [tx('outreach.agentPanels.audience'), text.audience(meta.audience)],
    [tx('outreach.agentPanels.purpose'), text.purpose(meta.purpose)],
    [tx('outreach.agentPanels.event'), text.trigger(t ? t.event : 'manual')],
  ]
  if (t && t.event !== 'manual') {
    rows.push([tx('outreach.agentPanels.delay'), text.minutes(t.delayMinutes)], [tx('outreach.agentPanels.looksBack'), text.minutes(t.lookbackMinutes)])
    rows.push([tx('outreach.agentPanels.dedupeOn'), t.dedupe ? <span className="font-mono text-xs">{t.dedupe}</span> : tx('outreach.agentPanels.none')])
    rows.push([tx('outreach.agentPanels.conditions'), when.length ? when.map(([k, v]) => `${k}: ${v}`).join(', ') : tx('outreach.agentPanels.none')])
  }
  return (
    <Card title={tx('outreach.agentPanels.trigger')} hint={tx('outreach.agentPanels.triggerHint')}>
      <dl className="space-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-2 text-sm">
            <dt className="w-24 shrink-0 text-xs text-foreground-muted pt-0.5">{k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

export function OutcomesPanel({ meta }: { meta: SkillMeta }) {
  const tx = useTranslations('controller.console')
  const list = meta.outcomes ?? []
  return (
    <Card title={tx('outreach.agentPanels.outcomes')} hint={tx('outreach.agentPanels.outcomesHint')}>
      {!list.length ? (
        <Muted>{tx('outreach.agentPanels.noOutcomes')}</Muted>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {list.map(o => (
            <span key={o} className="font-mono text-xs">
              <Badge>{o}</Badge>
            </span>
          ))}
        </div>
      )}
    </Card>
  )
}

/** Catalog grouped by area. Tick edits the front matter `tools:` list; a per-channel map is shown read-only. */
export function ToolsPanel({ meta, content, setContent, canEdit }: { meta: SkillMeta; content?: string; setContent?: (s: string) => void; canEdit: boolean }) {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const { tools, error } = useToolCatalog()
  const form = useMemo(() => (content != null ? readToolsForm(content) : ({ form: 'map' } as const)), [content])
  const editable = canEdit && !!setContent && content != null && form.form !== 'map'
  const selected = useMemo(() => {
    if (form.form === 'list') return new Set(form.names)
    return new Set(Object.values(meta.tools ?? {}).flat())
  }, [form, meta.tools])
  const groups = useMemo(() => {
    const m = new Map<string, CatalogTool[]>()
    for (const t of tools ?? []) m.set(t.group, [...(m.get(t.group) ?? []), t])
    return [...m.entries()].sort((a, b) => Object.keys(GROUP_LABEL).indexOf(a[0]) - Object.keys(GROUP_LABEL).indexOf(b[0]))
  }, [tools])
  const known = new Set((tools ?? []).map(t => t.name))
  const unknown = [...selected].filter(n => tools && !known.has(n))

  function toggle(t: CatalogTool, on: boolean) {
    if (!editable || !setContent || content == null) return
    const cur = form.form === 'list' ? form.names : []
    const next = on ? [...cur, t.name] : cur.filter(n => n !== t.name)
    const order = new Map((tools ?? []).map((x, i) => [x.name, i]))
    next.sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999))
    setContent(writeToolsList(content, [...new Set(next)]))
  }

  return (
    <Card
      title={tx('outreach.agentPanels.tools')}
      hint={
        form.form === 'map' && content != null
          ? tx('outreach.agentPanels.toolsMapHint')
          : editable
            ? tx('outreach.agentPanels.toolsEditHint')
            : tx('outreach.agentPanels.toolsReadHint')
      }
    >
      {error && <p className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!tools && !error && <div className="h-24 rounded-lg bg-surface-secondary animate-pulse" />}
      {!!unknown.length && <p className="mb-2 text-xs text-amber-700 dark:text-amber-400">{tx('outreach.agentPanels.notInCatalog', { tools: unknown.join(', ') })}</p>}
      <div className="space-y-4">
        {groups.map(([g, list]) => (
          <div key={g}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted mb-1">{text.toolGroup(g)}</h3>
            <ul className="divide-y divide-border-default/60">
              {list.map(t => {
                const on = t.mandatory || selected.has(t.name)
                return (
                  <li key={t.name} className="py-1.5">
                    <div className="flex flex-wrap items-start gap-x-2">
                      <div className="flex h-control shrink-0 items-center">
                        <Toggle size="sm" label={t.name} checked={on} disabled={t.mandatory || !editable} onChange={v => toggle(t, v)} />
                      </div>
                      <span className="min-w-0 flex-1 basis-48">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={EFFECT_TONE[t.effect] ?? 'muted'}>{text.effect(t.effect)}</Badge>
                          {t.mandatory && <Badge tone="blue">{tx('outreach.catalog.alwaysOn')}</Badge>}
                          <span className="text-[11px] text-foreground-muted">{t.channels.map(text.channel).join(', ')}</span>
                        </span>
                        <span className="block text-xs text-foreground-muted">{t.description}</span>
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  )
}

/** The four side panels for a parsed skill. Pass content + setContent from the editor to make Tools editable. */
export default function AgentPanels({ meta, content, setContent, canEdit }: { meta: SkillMeta; content?: string; setContent?: (s: string) => void; canEdit: boolean }) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 max-md:gap-4 items-start">
      <div className="space-y-5 max-md:space-y-4 min-w-0">
        <InputsPanel meta={meta} />
        <TriggerPanel meta={meta} />
        <OutcomesPanel meta={meta} />
      </div>
      <div className="min-w-0">
        <ToolsPanel meta={meta} content={content} setContent={setContent} canEdit={canEdit} />
      </div>
    </div>
  )
}
