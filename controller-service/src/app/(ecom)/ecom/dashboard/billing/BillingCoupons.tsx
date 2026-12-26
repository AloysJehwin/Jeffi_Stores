'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Loader2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import type { SiteCouponPick as Pick } from '@controller/lib/billing/coupon-apply'
import CouponField from '../../_ui/CouponField'
import { errorCls, secondaryBtn } from '../../onboard/ui'

/** The billing page's coupons: the field with the owner's own, and Showcase coupons waiting for a site. */
export default function BillingCoupons({ picks, tenantSlug }: { picks: Pick[]; tenantSlug: string }) {
  const router = useRouter()
  return (
    <div className="mt-6 max-w-xl space-y-4">
      <CouponField from="billing" kinds={['plan', 'addon', 'wallet_credit']} onChange={() => router.refresh()} />
      {picks.map(p => (
        <PickRow key={`${p.claimId}:${p.index}`} pick={p} tenantSlug={tenantSlug} />
      ))}
    </div>
  )
}

function PickRow({ pick, tenantSlug }: { pick: Pick; tenantSlug: string }) {
  const t = useTranslations('controller.ecom.coupons.bill')
  const router = useRouter()
  const [site, setSite] = useState(pick.sites[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function place() {
    if (!site || busy) return
    setBusy(true)
    setFailed(false)
    const r = await fetch(`/api/ecom/billing/coupon-site?tenant=${encodeURIComponent(tenantSlug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ claimId: pick.claimId, index: pick.index, siteId: site }),
    }).catch(() => null)
    setBusy(false)
    if (r?.ok) router.refresh()
    else setFailed(true)
  }

  return (
    <div className="text-sm text-foreground-secondary">
      <p className="mb-1.5 break-words">{t(pick.kind === 'showcase_site' ? 'pickSite' : 'pickMultilingual', { code: pick.code, months: pick.months })}</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <AdminSelect sm value={site} ariaLabel={t('pickSiteLabel', { code: pick.code })} options={pick.sites.map(s => ({ value: s.id, label: s.name }))} onChange={setSite} />
        </div>
        <button type="button" onClick={() => void place()} disabled={busy || !site} className={secondaryBtn}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('useOnSite')}
        </button>
      </div>
      {failed && <p role="alert" className={`mt-1.5 text-sm ${errorCls}`}>{t('pickFailed')}</p>}
    </div>
  )
}
