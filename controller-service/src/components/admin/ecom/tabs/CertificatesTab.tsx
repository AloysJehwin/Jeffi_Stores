import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import type { TenantDetail } from '@/lib/tenant-registry'
import type { AdminCertRow } from '@/lib/tenancy/tenant-ca'
import { StatusBadge, type StatusMap } from '@/components/admin/kit'
import { Field, FieldGrid, Mono, Section } from '../EcomUI'
import CertsTable from '../detail/CertsTable'
import IssueCertButton from '../detail/IssueCertButton'
import { known } from './tabs-text'

// i18n-keys: controller.console.tenantTabs.certificates.ownerCert.*

const OWNER_CERT: StatusMap = {
  active: { label: 'Active', tone: 'green' },
  expired: { label: 'Expired', tone: 'amber' },
  revoked: { label: 'Revoked', tone: 'red' },
  missing: { label: 'Not issued', tone: 'muted' },
}

const isActive = (c: AdminCertRow) => !c.revoked_at && new Date(c.expires_at) > new Date()

function ownerCertState(certs: AdminCertRow[], email: string | null): keyof typeof OWNER_CERT {
  if (!email) return 'missing'
  const e = email.toLowerCase()
  const mine = certs.filter(c => (c.issued_to ?? c.common_name).toLowerCase() === e)
  if (mine.some(isActive)) return 'active'
  if (!mine.length) return 'missing'
  return mine.some(c => !c.revoked_at) ? 'expired' : 'revoked'
}

function Expiry({ at }: { at: Date }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const d = Math.floor((new Date(at).getTime() - Date.now()) / 86_400_000)
  const cls = d < 0 ? 'text-red-600 dark:text-red-400' : d < 30 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'
  return (
    <span className={cls}>
      {f.date(at, {})}
      <span className="text-xs ms-1.5">{d < 0 ? t('tenantTabs.shared.expiredAgo', { days: String(-d) }) : t('tenantTabs.shared.daysLeft', { days: String(d) })}</span>
    </span>
  )
}

/** The store's admin access: the owner's certificate, the store's CA and every client certificate it issued. */
export default function CertificatesTab({
  tenant: t,
  certs,
  ca,
  ownerEmail,
}: {
  tenant: TenantDetail
  certs: AdminCertRow[]
  ca: { subject: string; expiresAt: Date } | null
  ownerEmail: string | null
}) {
  const tr = useTranslations('controller.console')
  const active = certs.filter(isActive)
  const state = ownerCertState(certs, ownerEmail)
  const canIssue = !!t.rds_endpoint

  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <Section
        title={tr('tenantTabs.certificates.ownerAccess')}
        action={canIssue ? <IssueCertButton tenantId={t.id} ownerEmail={ownerEmail} hasActive={state === 'active'} /> : undefined}
      >
        <FieldGrid>
          <Field label={tr('tenantTabs.certificates.owner')} value={ownerEmail ? <span className="break-all">{ownerEmail}</span> : <span className="text-foreground-muted">{tr('tenantTabs.certificates.noOwnerLinked')}</span>} />
          <Field label={tr('tenantTabs.certificates.ownerCertificate')} value={<StatusBadge status={state} map={OWNER_CERT} label={known(tr, 'tenantTabs.certificates.ownerCert', state)} />} />
        </FieldGrid>
        {!canIssue && <p className="mt-3 text-sm text-foreground-muted">{tr('tenantTabs.certificates.needsDatabase')}</p>}
      </Section>

      <Section title={tr('tenantTabs.certificates.caTitle')}>
        {!ca ? (
          <p className="text-sm text-foreground-muted">
            {tr.rich('tenantTabs.certificates.noCa', { slug: t.slug, m: c => <span className="font-mono text-xs">{c}</span> })}
          </p>
        ) : (
          <FieldGrid>
            <Field wide label={tr('tenantTabs.certificates.subject')} value={<Mono>{ca.subject}</Mono>} />
            <Field label={tr('tenantTabs.certificates.expires')} value={<Expiry at={ca.expiresAt} />} />
            <Field label={tr('tenantTabs.certificates.activeCertificates')} value={tr('tenantTabs.certificates.activeOfTotal', { active: String(active.length), total: String(certs.length) })} />
          </FieldGrid>
        )}
      </Section>

      <Section title={tr('tenantTabs.certificates.clientCerts')}>
        {certs.length === 0 ? (
          <p className="text-sm text-foreground-muted">{tr('tenantTabs.certificates.noClientCerts')}</p>
        ) : (
          <CertsTable tenantId={t.id} certs={certs} />
        )}
      </Section>
    </div>
  )
}
