import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import type { LucideIcon } from 'lucide-react'
import { CircleCheck, CircleQuestionMark, CircleX, TriangleAlert } from 'lucide-react'
import { StatusBadge, humanize, type StatusMap } from '@/components/admin/kit/status'
import { VERDICT_LABEL, type CheckStatus, type DocCheck as Check } from '@controller/lib/kyb/extract'
import type { KybDocView } from '@controller/lib/kyb/view'
import { Mono } from '../EcomUI'
import { dateIn, dateTimeIn, known, type Translate } from './tabs-text'

// i18n-keys: controller.console.tenantTabs.kyc.check.*
// i18n-keys: controller.console.tenantTabs.kyc.reviewLine.*

// A document on file (a selling licence or a KYB document) as the KYC tab shows it.

/** A document with what reviewing it needs beyond the KYB view: its file (the review's version) and who decided on it. */
export type DocFile = KybDocView & { version: string; reviewedBy: string | null; reviewedAt: string | null }

export const DOC_STATUS: StatusMap = {
  pending: { label: 'Pending', tone: 'amber' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
  expired: { label: 'Expired', tone: 'red' },
}

/** Who decided on a document and when, with the note the owner sees. */
export function reviewLine(t: Translate, f: Formatters, d: { status: string; reviewedAt: string | null; reviewedBy: string | null; reviewNote: string | null }): string | undefined {
  if (!d.reviewedAt) return d.reviewNote ?? undefined
  const what = d.status === 'rejected' ? 'rejected' : 'approved'
  const by = { name: d.reviewedBy ?? t('tenantTabs.kyc.reviewLine.anAdmin'), date: dateIn(f, d.reviewedAt) }
  return d.reviewNote ? t(`tenantTabs.kyc.reviewLine.${what}Note`, { ...by, note: d.reviewNote }) : t(`tenantTabs.kyc.reviewLine.${what}`, by)
}

const VERDICT: StatusMap = {
  verified: { label: VERDICT_LABEL.verified, tone: 'green' },
  review: { label: VERDICT_LABEL.review, tone: 'amber' },
  mismatch: { label: VERDICT_LABEL.mismatch, tone: 'red' },
  unreadable: { label: VERDICT_LABEL.unreadable, tone: 'red' },
  checking: { label: 'Being checked', tone: 'blue' },
  failed: { label: 'Couldn’t be checked', tone: 'amber' },
  stale: { label: 'Out of date', tone: 'amber' },
}

const STATUS: Record<CheckStatus, { icon: LucideIcon; cls: string }> = {
  pass: { icon: CircleCheck, cls: 'text-green-600 dark:text-green-400' },
  warn: { icon: TriangleAlert, cls: 'text-amber-600 dark:text-amber-400' },
  fail: { icon: CircleX, cls: 'text-red-600 dark:text-red-400' },
  missing: { icon: CircleQuestionMark, cls: 'text-foreground-muted' },
}

const norm = (v?: string) => (v ?? '').replace(/\s+/g, ' ').trim().toUpperCase()

function CheckLine({ c }: { c: Check }) {
  const t = useTranslations('controller.console')
  const status = STATUS[c.status] ? c.status : 'missing'
  const s = STATUS[status]
  const Icon = s.icon
  const value = (v: ReactNode) => (c.field === 'number' ? <Mono>{v}</Mono> : <span className="text-foreground">{v}</span>)
  const pair = (c.expected || c.found) && !(c.status === 'pass' && norm(c.expected) === norm(c.found))
  return (
    <li className="flex items-start gap-1.5 min-w-0">
      <Icon aria-hidden className={`mt-px h-3.5 w-3.5 shrink-0 ${s.cls}`} />
      <div className="min-w-0 break-words">
        <span className="sr-only">{t(`tenantTabs.kyc.check.result.${status}`)}: </span>
        <span className="font-medium text-foreground">{known(t, 'tenantTabs.kyc.check.compared', c.field) ?? humanize(c.field)}</span>
        <span className="text-foreground-secondary"> · {c.message}</span>
        {pair && (
          <div className="text-foreground-muted">
            {c.expected && c.found
              ? t.rich('tenantTabs.kyc.check.expectedAndFound', { expected: c.expected, found: c.found, v: value })
              : c.expected
                ? t.rich('tenantTabs.kyc.check.expected', { expected: c.expected, v: value })
                : t.rich('tenantTabs.kyc.check.found', { found: c.found ?? '', v: value })}
          </div>
        )}
      </div>
    </li>
  )
}

/**
 * A document's automatic check (lib/kyb/extract.ts): the verdict, each comparison with what the owner gave, and what
 * was read off the document. Nothing for a document that was never checked and carries no note.
 */
export default function DocCheck({ doc }: { doc: Pick<KybDocView, 'analysis' | 'analysisStatus' | 'current' | 'ownerNote'> }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const checking = doc.analysisStatus === 'pending'
  const failed = doc.analysisStatus === 'failed'
  // While it runs again, the previous result is about to be replaced.
  const a = checking ? null : doc.analysis
  if (!a && !checking && !failed && !doc.ownerNote) return null
  const checks = a?.checks ?? []
  const fields = Object.entries(a?.fields ?? {}).filter(([, v]) => v)
  const lines = checks.map((c, i) => <CheckLine key={i} c={c} />)
  const verdict = checking ? 'checking' : failed ? 'failed' : a?.verdict

  return (
    <div className="mt-2 rounded-lg border border-border-default bg-surface px-3 py-2 text-xs min-w-0">
      {(a || checking || failed) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium text-foreground">{t('tenantTabs.kyc.check.title')}</span>
          <StatusBadge status={verdict} map={VERDICT} label={known(t, 'tenantTabs.kyc.check.verdict', verdict)} />
          {a && !doc.current && <StatusBadge status="stale" map={VERDICT} label={t('tenantTabs.kyc.check.verdict.stale')} title={t('tenantTabs.kyc.check.staleTitle')} />}
          {a && (
            <span className="text-foreground-muted">
              {known(t, 'tenantTabs.kyc.check.engine', a.engine) ?? (a.source === 'text' ? t('tenantTabs.kyc.check.engine.pdf') : t('tenantTabs.kyc.check.engine.ocr'))} · {dateTimeIn(f, a.analyzedAt)}
            </span>
          )}
        </div>
      )}
      {failed && <p className="mt-1 text-foreground-muted">{t('tenantTabs.kyc.check.unreadableFile')}</p>}
      {lines.length > 0 &&
        (a?.verdict === 'verified' ? (
          <details className="mt-1.5">
            <summary className="cursor-pointer text-foreground-muted hover:text-foreground max-md:relative max-md:hit-44">
              {t('tenantTabs.kyc.check.passed', { count: lines.length })}
            </summary>
            <ul className="mt-1 space-y-1">{lines}</ul>
          </details>
        ) : (
          <ul className="mt-1.5 space-y-1">{lines}</ul>
        ))}
      {fields.length > 0 && (
        <div className="mt-1.5 min-w-0">
          <div className="text-foreground-muted">{t('tenantTabs.kyc.check.readOff')}</div>
          <dl className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 min-w-0">
            {fields.map(([k, v]) => (
              <div key={k} className="min-w-0 break-words">
                <dt className="inline text-foreground-muted">{known(t, 'tenantTabs.kyc.check.read', k) ?? humanize(k)}: </dt>
                <dd className="inline text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {doc.ownerNote && (
        <p className={`break-words whitespace-pre-line ${a || checking || failed ? 'mt-1.5' : ''}`}>
          {t.rich('tenantTabs.kyc.check.ownerNote', {
            note: doc.ownerNote,
            l: c => <span className="font-medium text-foreground">{c}</span>,
            n: c => <span className="text-foreground-secondary">{c}</span>,
          })}
        </p>
      )}
    </div>
  )
}
