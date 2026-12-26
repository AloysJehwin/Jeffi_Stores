'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { api, Card, Field, Fields } from '@/components/admin/kit'
import Ltr from '@/components/ui/Ltr'
import { useAp } from '@/contexts/AdminHostContext'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { EnquiryDetail } from '@/lib/enquiries/detail'
import { countryCodeFor, countryNameIn } from '@/lib/shared/address-formats'
import type { ChangeEnquiry } from '../EnquiryDetailClient'
import MatchControl, { type MatchHit } from './MatchControl'

const find = async (q: string): Promise<MatchHit[]> => {
  const { ok, data } = await api<{ items?: MatchHit[] }>(`/api/admin/suggest?type=customers&q=${encodeURIComponent(q)}`)
  return ok ? (data.items ?? []) : []
}

/** Who asks, as the site handed it over, and the account it belongs to. */
export default function EnquiryBuyer({ e, canWrite, change }: { e: EnquiryDetail; canWrite: boolean; change: ChangeEnquiry }) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const ap = useAp()
  const canCustomers = useHasScope('customers:read')
  const c = e.customer
  // The site names the country by its code or its name; the store's own goes without saying.
  const home = useStoreConfig().region?.country ?? 'IN'
  const code = countryCodeFor(e.buyer_country)
  const country = code ? code !== home && countryNameIn(locale, code) : e.buyer_country
  const address = [e.buyer_address, [e.buyer_city, e.buyer_pincode].filter(Boolean).join(' '), e.buyer_state, country].filter(Boolean).join(', ')
  const number = (v: string) => <Ltr>{v}</Ltr>

  const account = c ? (
    <Field
      label={t('enquiries.detail.account')}
      value={
        c.name !== null ? (
          <Link href={ap(`/admin/customers/${c.id}/view`)} className="font-medium text-foreground hover:text-accent-500 hover:underline">
            {c.name || c.email}
          </Link>
        ) : (
          t('enquiries.detail.accountHidden')
        )
      }
    />
  ) : (
    <Field label={t('enquiries.detail.account')} value={t('enquiries.detail.noAccount')} />
  )

  return (
    <Card title={t('enquiries.col.buyer')}>
      <Fields cols={1}>
        <Field label={t('enquiries.detail.name')} value={e.buyer_name} />
        {e.buyer_company && <Field label={t('enquiries.detail.company')} value={e.buyer_company} />}
        <Field label={t('enquiries.detail.phone')} value={e.buyer_phone && number(e.buyer_phone)} copy={e.buyer_phone ?? undefined} />
        {e.buyer_phone_alt && <Field label={t('enquiries.detail.otherPhone')} value={number(e.buyer_phone_alt)} copy={e.buyer_phone_alt} />}
        <Field label={t('enquiries.detail.email')} value={e.buyer_email && number(e.buyer_email)} copy={e.buyer_email ?? undefined} />
        {e.buyer_email_alt && <Field label={t('enquiries.detail.otherEmail')} value={number(e.buyer_email_alt)} copy={e.buyer_email_alt} />}
        <Field label={t('enquiries.detail.address')} value={address} />
        {!canWrite && account}
      </Fields>
      {canWrite && (
        <div className="mt-3">
          <MatchControl<MatchHit>
            matched={!!c}
            find={canCustomers ? find : null}
            findLabel={t('enquiries.match.findCustomer')}
            changeLabel={c ? t('enquiries.match.otherCustomer') : t('enquiries.match.pickCustomer')}
            onPick={h => change({ customerId: h.id })}
            onRemove={() => change({ customerId: null })}
          >
            <dl>{account}</dl>
          </MatchControl>
        </div>
      )}
    </Card>
  )
}
