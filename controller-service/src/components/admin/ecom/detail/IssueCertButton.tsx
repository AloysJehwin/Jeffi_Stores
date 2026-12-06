'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { KeyRound } from 'lucide-react'
import { ActionButton, Dialog, FormButton, FormField, TextInput, useActionToast } from '@/components/admin/kit'

/** Issue (or re-issue) a super_admin client certificate for the store; the invite goes by email. Platform admins only. */
export default function IssueCertButton({ tenantId, ownerEmail, hasActive }: { tenantId: string; ownerEmail: string | null; hasActive: boolean }) {
  const router = useRouter()
  const toast = useActionToast()
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState(ownerEmail ?? '')
  const [revoke, setRevoke] = useState(false)
  const [pending, setPending] = useState(false)
  const other = !ownerEmail || email.trim().toLowerCase() !== ownerEmail.toLowerCase()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setPending(true)
    try {
      const res = await fetch(`/api/admin/ecom/${tenantId}/certs/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() || undefined, revokeExisting: revoke }),
      }).catch(() => null)
      const data = await res?.json().catch(() => ({}))
      if (!res?.ok) return toast.error(data?.error || t('tenantDetail.issueCert.failed'))
      const count: number = data.revoked?.length ?? 0
      const to = String(data.issuedTo)
      if (data.emailed === false) toast.warning(count ? t('tenantDetail.issueCert.emailFailedRevoked', { to, count }) : t('tenantDetail.issueCert.emailFailed', { to }))
      else toast.success(count ? t('tenantDetail.issueCert.issuedRevoked', { to, count }) : t('tenantDetail.issueCert.issued', { to }))
      setOpen(false)
      router.refresh()
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <ActionButton
        action={{ label: hasActive ? t('tenantDetail.issueCert.reissueAction') : t('tenantDetail.issueCert.issueAction'), icon: KeyRound, onClick: () => setOpen(true), scope: 'ecom_customers:write' }}
      />
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={hasActive ? t('tenantDetail.issueCert.reissueTitle') : t('tenantDetail.issueCert.issueTitle')}
        description={t('tenantDetail.issueCert.description')}
        footer={
          <>
            <FormButton type="button" variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              {tc('actions.cancel')}
            </FormButton>
            <FormButton form="issue-cert-form" pending={pending} pendingLabel={t('tenantDetail.issueCert.issuing')}>
              {t('tenantDetail.issueCert.issue')}
            </FormButton>
          </>
        }
      >
        <form id="issue-cert-form" onSubmit={submit} className="space-y-4 min-w-0">
          <FormField
            label={t('tenantDetail.issueCert.email')}
            htmlFor="issue-cert-email"
            required
            hint={
              other
                ? t('tenantDetail.issueCert.notOwner')
                : t('tenantDetail.issueCert.owner')
            }
          >
            <TextInput id="issue-cert-email" type="email" required autoComplete="off" value={email} onChange={e => setEmail(e.target.value)} />
          </FormField>
          <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
            <input type="checkbox" checked={revoke} onChange={e => setRevoke(e.target.checked)} className="mt-0.5 rounded" />
            <span className="min-w-0">
              {t('tenantDetail.issueCert.revokeCurrent')}
              <span className="block text-xs text-foreground-muted">{t('tenantDetail.issueCert.revokeHint')}</span>
            </span>
          </label>
        </form>
      </Dialog>
    </>
  )
}
