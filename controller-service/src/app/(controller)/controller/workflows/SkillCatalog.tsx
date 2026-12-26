'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, Badge, btnGhost } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { API } from './shared'
import { useOutreachText } from './outreach-text'

type Tool = { name: string; description: string; channels: string[]; effect: string; mandatory: boolean; group?: string }
type Catalog = { tools: Tool[]; limits: Record<string, number>; placeholders: string[] }

/** What a skill author can name: the tools, the hard limits and the {{placeholders}}. Loaded on first open. */
export default function SkillCatalog() {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const [open, setOpen] = useState(false)
  const [cat, setCat] = useState<Catalog | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function toggle() {
    const next = !open
    setOpen(next)
    if (next && !cat) {
      const { ok, data } = await api<Catalog>(`${API}/catalog`)
      if (!ok) return setError(data.error || tx('outreach.catalog.loadFailed'))
      setError(null)
      setCat(data)
    }
  }

  return (
    <Card
      title={tx('outreach.catalog.title')}
      hint={tx('outreach.catalog.hint')}
      action={
        <button type="button" className={btnGhost} aria-expanded={open} onClick={toggle}>
          {open ? tx('outreach.catalog.hide') : tx('outreach.catalog.show')}
        </button>
      }
    >
      {!open && <p className="text-sm text-foreground-muted">{tx('outreach.catalog.closed')}</p>}
      {open && error && <p className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
      {open && !cat && !error && <div className="h-24 rounded-lg bg-surface-secondary animate-pulse" />}
      {open && cat && (
        <div className="space-y-5 max-md:space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-start text-xs text-foreground-muted border-b border-border-default [&>th]:font-medium">
                  <th className="py-1.5 pe-3">{tx('outreach.catalog.tool')}</th>
                  <th className="py-1.5 pe-3">{tx('outreach.catalog.group')}</th>
                  <th className="py-1.5 pe-3">{tx('outreach.catalog.channels')}</th>
                  <th className="py-1.5 pe-3">{tx('outreach.catalog.effect')}</th>
                  <th className="py-1.5">{tx('outreach.catalog.what')}</th>
                </tr>
              </thead>
              <tbody>
                {cat.tools.map(t => (
                  <tr key={t.name} className="border-t border-border-default/60 align-top">
                    <td className="py-1.5 pe-3 whitespace-nowrap">
                      <span className="font-mono text-xs">{t.name}</span> {t.mandatory && <Badge tone="blue">{tx('outreach.catalog.alwaysOn')}</Badge>}
                    </td>
                    <td className="py-1.5 pe-3 text-xs">{t.group != null ? text.toolGroup(t.group) : '-'}</td>
                    <td className="py-1.5 pe-3 text-xs">{t.channels.map(text.channel).join(', ')}</td>
                    <td className="py-1.5 pe-3 text-xs">{text.effect(t.effect)}</td>
                    <td className="py-1.5 text-xs text-foreground-muted">{t.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground mb-1">{tx('outreach.catalog.hardLimits')}</h3>
            <table className="text-sm">
              <tbody>
                {Object.entries(cat.limits).map(([k, v]) => (
                  <tr key={k} className="border-t border-border-default/60">
                    <td className="py-1 pe-6 font-mono text-xs">{k}</td>
                    <td className="py-1 tabular-nums">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!!cat.placeholders?.length && (
            <div className="flex flex-wrap gap-1.5">
              {cat.placeholders.map(p => (
                <span key={p} className="font-mono text-xs">
                  <Badge>{`{{${p}}}`}</Badge>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
