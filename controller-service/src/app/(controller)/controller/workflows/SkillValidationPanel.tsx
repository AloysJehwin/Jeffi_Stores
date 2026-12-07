'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/admin/kit/core'
import { LANGUAGE_LABEL, type SkillValidation } from './shared'
import { useOutreachText } from './outreach-text'

const ICON_ERR = 'text-red-600 dark:text-red-400'
const ICON_WARN = 'text-amber-700 dark:text-amber-400'

export function Issues({ validation }: { validation: SkillValidation }) {
  const tx = useTranslations('controller.console')
  if (!validation.issues.length) return null
  return (
    <ul className="space-y-1 break-words text-sm" aria-label={tx('outreach.validation.issues')}>
      {validation.issues.map((i, n) => (
        <li key={`${i.code}-${n}`} className={i.level === 'error' ? ICON_ERR : ICON_WARN}>
          <span className="font-medium">{i.level === 'error' ? tx('outreach.validation.error') : tx('outreach.validation.warning')}</span>
          {i.line ? <span className="tabular-nums"> {tx('outreach.validation.line', { line: String(i.line) })}</span> : null}: {i.message}
        </li>
      ))}
    </ul>
  )
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex gap-2 text-sm">
    <dt className="w-24 shrink-0 text-xs text-foreground-muted pt-0.5">{label}</dt>
    <dd className="min-w-0 text-foreground break-words">{children}</dd>
  </div>
)

/** Parsed metadata and the tools per channel, with unknown tool names flagged. */
export function ParsedMeta({ validation }: { validation: SkillValidation }) {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const skill = validation.skill
  if (!skill) return null
  const m = skill.meta
  const byName = new Map(validation.tools.map(t => [t.name, t]))
  const limits = Object.entries(m.limits ?? {})
  return (
    <div className="space-y-3">
      <dl className="space-y-1">
        <Row label={tx('outreach.validation.name')}>
          <span className="font-mono text-xs">{m.name}</span>
        </Row>
        <Row label={tx('outreach.validation.title')}>{m.title}</Row>
        <Row label={tx('outreach.validation.flow')}>{text.flow(m.flow)}</Row>
        <Row label={tx('outreach.validation.channels')}>{m.channels.map(text.channel).join(', ') || '-'}</Row>
        <Row label={tx('outreach.validation.languages')}>{tx('outreach.validation.languagesWithDefault', { languages: m.languages.map(l => LANGUAGE_LABEL[l] ?? l).join(', ') || '-', language: LANGUAGE_LABEL[m.defaultLanguage] ?? m.defaultLanguage })}</Row>
        <Row label={tx('outreach.validation.persona')}>{Object.entries(m.persona ?? {}).map(([l, n]) => `${LANGUAGE_LABEL[l] ?? l}: ${n}`).join(', ') || tx('outreach.validation.defaultNames')}</Row>
        <Row label={tx('outreach.validation.tone')}>{m.tone || '-'}</Row>
        <Row label={tx('outreach.validation.limits')}>{limits.length ? limits.map(([k, v]) => `${k}: ${v}`).join(', ') : tx('outreach.validation.hardLimitsOnly')}</Row>
      </dl>
      <div>
        <div className="text-xs text-foreground-muted mb-1">{tx('outreach.validation.toolsPerChannel')}</div>
        <div className="space-y-1.5">
          {(['voice', 'whatsapp', 'follow_up'] as const).map(ch => {
            const names = m.tools?.[ch] ?? []
            return (
              <div key={ch} className="flex flex-wrap items-center gap-1.5 text-sm">
                <span className="w-20 shrink-0 text-xs text-foreground-muted">{text.channel(ch)}</span>
                {names.length ? (
                  names.map(n => {
                    const t = byName.get(n)
                    return (
                      <span key={n} title={t && !t.known ? tx('outreach.validation.unknownIgnored') : t ? tx('outreach.validation.runsOn', { channels: t.channels.join(', ') }) : undefined}>
                        <Badge tone={t && !t.known ? 'red' : 'muted'}>{t && !t.known ? tx('outreach.validation.unknownTool', { name: n }) : n}</Badge>
                      </span>
                    )
                  })
                ) : (
                  <span className="text-xs text-foreground-muted">{tx('outreach.validation.noneListed')}</span>
                )}
              </div>
            )
          })}
          <p className="text-xs text-foreground-muted">{tx('outreach.validation.mandatory')}</p>
        </div>
      </div>
    </div>
  )
}

export function ValidationSummary({ validation, checking, error }: { validation: SkillValidation | null; checking: boolean; error?: string | null }) {
  const tx = useTranslations('controller.console')
  if (error) return <p className={`break-words text-sm ${ICON_ERR}`}>{error}</p>
  if (!validation) return <p className="text-sm text-foreground-muted">{checking ? tx('outreach.validation.checking') : tx('outreach.validation.paste')}</p>
  const errors = validation.issues.filter(i => i.level === 'error').length
  const warns = validation.issues.length - errors
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={validation.ok ? 'green' : 'red'}>{validation.ok ? tx('outreach.validation.valid') : tx('outreach.validation.hasErrors')}</Badge>
        {errors > 0 && <Badge tone="red">{tx('outreach.validation.errorCount', { count: errors })}</Badge>}
        {warns > 0 && <Badge tone="amber">{tx('outreach.validation.warningCount', { count: warns })}</Badge>}
        {checking && <span className="text-xs text-foreground-muted">{tx('outreach.validation.checking')}</span>}
      </div>
      <Issues validation={validation} />
      <ParsedMeta validation={validation} />
    </div>
  )
}
