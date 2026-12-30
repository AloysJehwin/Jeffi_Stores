import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { isIndiaStore } from '@/lib/region/country-policy'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { docStanding, todayIst } from '@controller/lib/catalog/compliance'
import { ENTITY_TYPES, PAN_HOLDERS } from '@controller/lib/kyb/ids'
import {
  ITEM_LABEL,
  KYB_DOCS,
  MESSAGING_PURPOSES,
  MESSAGING_VOLUMES,
  SERVICE_LABEL,
  type KybItem,
  type KybService,
  type MessagingUse,
} from '@controller/lib/kyb/requirements'
import type { KybView } from '@controller/lib/kyb/view'
import { joinAddress, taxIdRequired } from '@controller/lib/kyb/intl'
import { Field, Mono } from '../EcomUI'
import ComplianceDocRow from './ComplianceDocRow'
import DocCheck, { DOC_STATUS, reviewLine, type DocFile } from './DocCheck'
import KybRecheckButton from './KybRecheckButton'
import type { KybReadiness } from './KybGate'
import { dateIn, known, type Translate } from './tabs-text'

// i18n-keys: controller.console.tenantTabs.kyc.section.*
// i18n-keys: controller.console.tenantTabs.kyc.services.*
// i18n-keys: controller.console.tenantTabs.kyc.items.*
// i18n-keys: controller.console.tenantTabs.kyc.docTypes.*
// i18n-keys: controller.console.tenantTabs.kyc.docStatus.*
// i18n-keys: controller.console.tenantTabs.kyc.entityTypes.*
// i18n-keys: controller.console.tenantTabs.kyc.purposes.*
// i18n-keys: controller.console.tenantTabs.kyc.volumes.*

// The KYC tab's Business verification: where each service stands against infra/docs/KYB.md, the business's answers, and
// its KYB documents with their automatic checks.

const SERVICES: KybService[] = ['store', 'messaging', 'documents']

const READINESS: StatusMap = {
  verified: { label: 'Verified', tone: 'green' },
  ready: { label: 'Complete', tone: 'blue' },
  todo: { label: 'Incomplete', tone: 'amber' },
}

const ITEM_STATE: StatusMap = {
  missing: { label: 'Missing', tone: 'red' },
  invalid: { label: 'Needs fixing', tone: 'red' },
  rejected: { label: 'Rejected', tone: 'red' },
  checking: { label: 'Being checked', tone: 'blue' },
  review: { label: 'Waiting for review', tone: 'amber' },
  complete: { label: 'Complete', tone: 'green' },
  approved: { label: 'Verified', tone: 'green' },
  not_needed: { label: 'Not needed', tone: 'muted' },
}

const H3 = 'text-xs font-semibold uppercase tracking-wide text-foreground-muted'

const itemLabel = (t: Translate, i: KybItem) => known(t, 'tenantTabs.kyc.items', i) ?? ITEM_LABEL[i]
const serviceLabel = (t: Translate, s: KybService) => known(t, 'tenantTabs.kyc.services', s) ?? SERVICE_LABEL[s]

/** Where the services one approval switches on stand, for the approval buttons. */
export function readinessOf(t: Translate, kyb: KybView, services: KybService[]): KybReadiness | undefined {
  const st = services.map(s => kyb.services[s]).filter(Boolean)
  if (!st.length) return undefined
  const todo = [...new Set(st.flatMap(s => s.todo))]
  return { ready: st.every(s => s.ready), verified: st.every(s => s.verified), todo: todo.map(i => ({ label: itemLabel(t, i), problem: kyb.items[i]?.problem })) }
}

function approvalText(t: Translate, s: KybService, kyb: KybView): string {
  const st = kyb.services[s]
  const key = (k: string) => t(`tenantTabs.kyc.section.approval.${k}`)
  if (s === 'store') return key(kyb.status === 'approved' ? 'kycApproved' : kyb.status === 'rejected' ? 'kycRejected' : kyb.status === 'pending' ? 'kycPending' : 'kycNone')
  if (st.approval === 'pending') return key('waiting')
  if (st.approval) return key(st.approval === 'approved' ? 'approved' : 'rejected')
  return key(st.active ? 'legacy' : 'notRequested')
}

function MessagingAnswers({ m }: { m: Partial<MessagingUse> }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const purposes = (m.purposes ?? []).map(id => known(t, 'tenantTabs.kyc.purposes', id) ?? MESSAGING_PURPOSES.find(p => p.id === id)?.label ?? id)
  const volume = known(t, 'tenantTabs.kyc.volumes', m.volume) ?? MESSAGING_VOLUMES.find(v => v.id === m.volume)?.label
  return (
    <div className="col-span-full min-w-0">
      <dt className="text-xs text-foreground-muted">{t('tenantTabs.kyc.section.howTheyMessage')}</dt>
      <dd className="mt-0.5 space-y-1 text-sm text-foreground min-w-0 break-words">
        <p>
          {purposes.length ? purposes.join(', ') : '-'}
          {volume && <span className="text-foreground-muted"> · {volume}</span>}
        </p>
        {m.optIn && (
          <p className="text-xs whitespace-pre-line">
            {t.rich('tenantTabs.kyc.section.optIn', { text: m.optIn, l: c => <span className="text-foreground-muted">{c}</span> })}
          </p>
        )}
        {m.sample && (
          <p className="text-xs whitespace-pre-line">
            {t.rich('tenantTabs.kyc.section.sample', { text: m.sample, l: c => <span className="text-foreground-muted">{c}</span> })}
          </p>
        )}
        <p className="text-xs text-foreground-muted">
          {m.acceptedAt ? t('tenantTabs.kyc.section.policyAccepted', { version: m.policyVersion ?? '-', date: dateIn(f, m.acceptedAt) }) : t('tenantTabs.kyc.section.policyNotAccepted')}
        </p>
      </dd>
    </div>
  )
}

function Answers({ kyb, messaging }: { kyb: KybView; messaging: boolean }) {
  const t = useTranslations('controller.console')
  const p = kyb.profile
  // Outside India (lib/kyb/intl.ts): a tax ID where the PAN goes, no business type or GST, and the country in the address.
  const india = isIndiaStore({ country: kyb.country ?? '' })
  const address = india
    ? [p.addressLine, p.city, [p.state, p.pincode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : joinAddress(kyb.country ?? '', { line: p.addressLine, city: p.city, region: p.state, postcode: p.pincode })
  const taxLabel = taxIdRequired(kyb.country ?? '')
    ? (known(t, 'tenantTabs.kyc.section', 'vatNumber') ?? 'VAT number')
    : (known(t, 'tenantTabs.kyc.section', 'taxId') ?? 'Tax ID')
  const holder = p.pan ? PAN_HOLDERS[p.pan[3]] : undefined
  const issuedTo = holder && (known(t, 'tenantTabs.kyc.section.panIssuedTo', p.pan?.[3]) ?? t('tenantTabs.kyc.section.issuedTo', { holder }))
  const gst =
    p.gstRegistered === true ? (
      p.gstin ? <Mono>{p.gstin}</Mono> : t('tenantTabs.kyc.section.noGstin')
    ) : p.gstRegistered === false ? (
      <>
        {p.gstExemptReason
          ? t('tenantTabs.kyc.section.notRegisteredReason', { reason: known(t, 'tenantTabs.kyc.section.gstExempt', p.gstExemptReason) ?? p.gstExemptReason })
          : t('tenantTabs.kyc.section.notRegistered')}
        {p.gstExemptNote && <span className="block text-xs text-foreground-muted whitespace-pre-line">{p.gstExemptNote}</span>}
      </>
    ) : (
      t('tenantTabs.kyc.section.notAnswered')
    )
  // Only http(s) addresses become links: the owner typed it.
  const website = p.website ? (
    /^https?:\/\//i.test(p.website) ? (
      <a href={p.website} target="_blank" rel="noopener noreferrer nofollow" className="text-accent-600 hover:underline break-all">
        {p.website}
      </a>
    ) : (
      p.website
    )
  ) : null

  return (
    <dl className="mt-3 grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 min-w-0">
      <Field label={t('tenantTabs.kyc.section.legalName')} value={p.legalName} />
      {p.tradeName && <Field label={t('tenantTabs.kyc.section.tradeName')} value={p.tradeName} />}
      {india && <Field label={t('tenantTabs.kyc.section.businessType')} value={known(t, 'tenantTabs.kyc.entityTypes', p.entityType) ?? ENTITY_TYPES.find(e => e.id === p.entityType)?.label ?? p.entityType} />}
      {!india && <Field label={taxLabel} value={p.pan ? <Mono>{p.pan}</Mono> : null} />}
      {india && <Field
        label="PAN"
        value={
          p.pan ? (
            <>
              <Mono>{p.pan}</Mono>
              {issuedTo && <span className="block text-xs text-foreground-muted">{issuedTo}</span>}
            </>
          ) : null
        }
      />}
      {india && <Field label="GST" value={gst} />}
      <Field label={t('tenantTabs.kyc.section.signatory')} value={p.authorizedName ? `${p.authorizedName}${p.authorizedDesignation ? `, ${p.authorizedDesignation}` : ''}` : null} />
      {p.mobile && <Field label={t('tenantTabs.kyc.section.mobile')} value={p.mobile} />}
      {(p.website || messaging) && <Field label={t('tenantTabs.kyc.section.website')} value={website} />}
      <Field wide label={t('tenantTabs.kyc.section.address')} value={address || null} />
      {p.messagingUse && <MessagingAnswers m={p.messagingUse} />}
    </dl>
  )
}

const DOC_ORDER = Object.keys(KYB_DOCS)
const docRank = (t: string) => (DOC_ORDER.includes(t) ? DOC_ORDER.indexOf(t) : DOC_ORDER.length)

export default function KybSection({
  tenantId,
  kyb,
  files,
  storeRequest,
}: {
  tenantId: string
  kyb: KybView
  /** Every document on file by id, KYB and licences. */
  files: Record<string, DocFile>
  /** An API workspace applying for a store: the store's KYB counts. */
  storeRequest: boolean
}) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const today = todayIst()
  const shown = SERVICES.filter(s => kyb.services[s].active || kyb.services[s].approval != null || (s === 'store' && storeRequest))
  const items = (Object.keys(ITEM_LABEL) as KybItem[]).filter(i => shown.some(s => kyb.services[s].required.includes(i)))
  const checking = Object.values(files).filter(file => file.analysisStatus === 'pending').length
  const docs = [...kyb.docs].sort((a, b) => docRank(a.docType) - docRank(b.docType))

  return (
    <section data-card="" className="rounded-xl border border-border-default p-4 sm:p-5 bg-surface-elevated min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('tenantTabs.kyc.verificationTitle')}</h2>
        <KybRecheckButton tenantId={tenantId} checking={checking} />
      </div>
      <p className="text-xs text-foreground-muted mb-4">
        {t('tenantTabs.kyc.section.intro')}
      </p>

      {shown.length ? (
        <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2 min-w-0">
          <div className="min-w-0">
            <h3 className={H3}>{t('tenantTabs.kyc.section.services')}</h3>
            <ul className="mt-1 divide-y divide-border-default">
              {shown.map(s => {
                const st = kyb.services[s]
                const state = st.verified ? 'verified' : st.ready ? 'ready' : 'todo'
                return (
                  <li key={s} className="py-2.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-sm font-medium text-foreground">{serviceLabel(t, s)}</span>
                      <StatusBadge status={state} map={READINESS} label={state === 'todo' ? t('tenantTabs.kyc.section.toDo', { count: String(st.todo.length) }) : t(`tenantTabs.kyc.section.readiness.${state}`)} />
                      <span className="text-xs text-foreground-muted">{approvalText(t, s, kyb)}</span>
                    </div>
                    {st.todo.length > 0 && <p className="mt-0.5 text-xs text-foreground-muted break-words">{t('tenantTabs.kyc.gate.todoList', { items: st.todo.map(i => itemLabel(t, i)).join(', ') })}</p>}
                  </li>
                )
              })}
            </ul>
          </div>
          <div className="min-w-0">
            <h3 className={H3}>{t('tenantTabs.kyc.section.checklist')}</h3>
            <ul className="mt-1 divide-y divide-border-default">
              {items.map(i => (
                <li key={i} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2.5 min-w-0">
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="text-sm text-foreground">{itemLabel(t, i)}</div>
                    {kyb.items[i]?.problem && <div className="text-xs text-foreground-muted break-words">{kyb.items[i]?.problem}</div>}
                  </div>
                  <StatusBadge status={kyb.items[i]?.state ?? 'missing'} map={ITEM_STATE} label={known(t, 'tenantTabs.kyc.section.itemState', kyb.items[i]?.state)} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <p className="text-sm text-foreground-muted">{t('tenantTabs.kyc.section.nothingNeeded')}</p>
      )}

      <div className="mt-5 border-t border-border-default pt-4 min-w-0">
        <h3 className={H3}>{t('tenantTabs.kyc.section.answers')}</h3>
        <Answers kyb={kyb} messaging={shown.includes('messaging')} />
      </div>

      <div className="mt-5 border-t border-border-default pt-4 min-w-0">
        <h3 className={H3}>{t('tenantTabs.kyc.section.documents')}</h3>
        {docs.length ? (
          <ul className="mt-1 divide-y divide-border-default min-w-0">
            {docs.map(d => {
              const file = files[d.id]
              const expired = !!d.expiresOn && d.expiresOn < today
              const standing = docStanding({ status: d.status, expires_on: d.expiresOn }, today)
              return (
                <ComplianceDocRow
                  key={d.id}
                  tenantId={tenantId}
                  docId={d.id}
                  version={file?.version}
                  name={known(t, 'tenantTabs.kyc.docTypes', d.docType) ?? d.label}
                  pending={d.status === 'pending'}
                  lapsed={expired}
                  badge={<StatusBadge status={standing} map={DOC_STATUS} label={known(t, 'tenantTabs.kyc.docStatus', standing)} />}
                  href={`/api/admin/ecom/kyc/${tenantId}/doc/${d.id}`}
                  review={reviewLine(t, f, { ...d, reviewedBy: file?.reviewedBy ?? null, reviewedAt: file?.reviewedAt ?? null })}
                  check={<DocCheck doc={d} />}
                  detail={
                    <>
                      {d.number && (
                        <>
                          <Mono>{d.number}</Mono>
                          {' · '}
                        </>
                      )}
                      {d.expiresOn && (
                        <span className={expired ? 'text-red-600 dark:text-red-400' : undefined}>
                          {t(expired ? 'tenantTabs.kyc.expired' : 'tenantTabs.kyc.expires', { date: dateIn(f, d.expiresOn) })}
                          {' · '}
                        </span>
                      )}
                      {t('tenantTabs.kyc.sent', { date: dateIn(f, d.uploadedAt) })}
                    </>
                  }
                />
              )
            })}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-foreground-muted">{t('tenantTabs.kyc.section.noDocuments')}</p>
        )}
      </div>
    </section>
  )
}
