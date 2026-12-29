'use client'

import { useTranslations } from 'next-intl'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'

export type LibState = { state: string; held?: string | null; reason?: string | null }

export type LibItem = {
  slug: string
  domain: string
  name: string
  use_case: string
  audience: string
  category: string
  lang: string
  body: string
  samples?: Record<string, string>
  button_type: 'url' | 'quick_reply' | null
  buttons?: string[]
  locales: string[]
  added?: Record<string, LibState>
}

const TONE: Record<string, Tone> = { approved: 'green', pending: 'amber', queued: 'amber', rejected: 'red', failed: 'red' }

// i18n-keys: admin.marketing.waLibrary.state.*
// i18n-keys: admin.marketing.waLibrary.audience.*
// i18n-keys: admin.marketing.waLibrary.category.*
// i18n-keys: admin.marketing.waLibrary.lang.*
export default function WaLibraryRow({ item, checked, onToggle }: { item: LibItem; checked: boolean; onToggle: () => void }) {
  const t = useTranslations('admin.marketing.waLibrary')
  const word = (group: string, key: string) => (t.has(`${group}.${key}`) ? t(`${group}.${key}`) : key)
  const added = Object.entries(item.added ?? {})
  // Variables stay readable as {{1}}; the sample value is the hover text.
  const parts = item.body.split(/(\{\{\d+\}\})/g)
  return (
    <li className={`flex gap-3 border-b border-border-default px-4 py-3 ${checked ? 'bg-surface-secondary' : ''}`}>
      <input
        type="checkbox"
        className="mt-1 h-4 w-4 shrink-0 accent-accent-500"
        checked={checked}
        onChange={onToggle}
        aria-label={t('list.select', { name: item.name })}
      />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium text-foreground">{item.name}</span>
          <span className={badgeCls('blue')}>{word('category', item.category)}</span>
          <span className={badgeCls('muted')}>{word('audience', item.audience)}</span>
        </div>
        <p className="text-xs text-foreground-muted">{item.use_case}</p>
        <p className="whitespace-pre-line rounded-lg bg-surface-secondary px-3 py-2 text-sm text-foreground-secondary [overflow-wrap:anywhere]">
          {parts.map((p, i) => {
            const n = /^\{\{(\d+)\}\}$/.exec(p)?.[1]
            if (!n) return p
            const sample = item.samples?.[n]
            return (
              <span key={i} className="font-mono text-xs text-foreground-muted" title={sample ? t('list.variable', { sample }) : undefined}>
                {p}
              </span>
            )
          })}
        </p>
        {!!item.buttons?.length && (
          <div className="flex flex-wrap gap-1.5">
            {item.buttons.map(b => (
              <span key={b} className="rounded border border-border-default px-2 py-0.5 text-xs text-foreground-secondary">
                {b}
              </span>
            ))}
          </div>
        )}
        {added.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {added.map(([loc, s]) => {
              const held = s.state === 'queued' && s.held === 'account_full'
              const label = held ? word('state', 'held') : word('state', s.state)
              return (
                <span key={loc} className={badgeCls(TONE[s.state] ?? 'muted')} title={s.reason || `${word('lang', loc)}: ${label}`}>
                  {loc.toUpperCase()} {label}
                </span>
              )
            })}
          </div>
        )}
      </div>
    </li>
  )
}
