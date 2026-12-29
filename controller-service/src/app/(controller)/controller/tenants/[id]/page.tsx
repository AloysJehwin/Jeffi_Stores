import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { controllerPageArea } from '@/lib/controller-auth/page'
import {
  getTenantBilling,
  getTenantOwners,
  getTenantSocialAccounts,
  listIntegrationCredentials,
  getTenantBankAccount,
  lookupTenantContextById,
  hasService,
  type TenantDetail,
  type TenantKyc,
} from '@/lib/tenant-registry'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { queryMany } from '@/lib/shared/db'
import type { ShipmentRow } from '@controller/lib/orders/tenant-shipments-shared'
import { listTenantAdminCerts, getTenantCa } from '@/lib/tenancy/tenant-ca'
import { DETAIL_PAGE_SIZE, loadInfraDetail, loadTenantDetail, pageParam } from '@controller/lib/ecom/detail'
import { TenantTabNav, isTenantTab, type TenantTab } from '@controller/components/admin/ecom/EcomUI'
import TenantObjectHeader from '@controller/components/admin/ecom/TenantObjectHeader'
import { rowRegion } from '@controller/components/admin/ecom/cells'
import OverviewTab from '@controller/components/admin/ecom/tabs/OverviewTab'
import { otherBusinessesOf } from '@controller/lib/customers/same'
import ProvisioningTab from '@controller/components/admin/ecom/tabs/ProvisioningTab'
import InfrastructureTab from '@controller/components/admin/ecom/tabs/InfrastructureTab'
import CommerceTab from '@controller/components/admin/ecom/tabs/CommerceTab'
import ShipmentsTab from '@controller/components/admin/ecom/tabs/ShipmentsTab'
import KycTab from '@controller/components/admin/ecom/tabs/KycTab'
import { complianceAttention, listComplianceDocuments } from '@controller/lib/catalog/compliance-docs'
import { tenantOwnerId } from '@controller/lib/kyb/gate'
import { getKybRecord, listAllDocuments } from '@controller/lib/kyb/store'
import { docView, loadKybView } from '@controller/lib/kyb/view'
import { storeCoupons } from '@controller/lib/platform-coupons/admin'
import AccessTab from '@controller/components/admin/ecom/tabs/AccessTab'
import CertificatesTab from '@controller/components/admin/ecom/tabs/CertificatesTab'
import MessagingTab from '@controller/components/admin/ecom/tabs/MessagingTab'
import NumbersTab from '@controller/components/admin/ecom/tabs/NumbersTab'
import { showNumbersTab } from '@controller/lib/ecom/numbers-tab'

export const dynamic = 'force-dynamic'

type Search = { tab?: string; tp?: string; lp?: string }

/**
 * The Store detail page: the tenant's header (shared with Instance, Status and Billing) and its tabs. Each tab
 * is a real URL (an alert email can point at ?tab=provisioning) and loads only its own data.
 */
export default async function TenantObjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  await controllerPageArea('tenants')
  const [{ id }, sp] = await Promise.all([params, searchParams])
  const d = await loadTenantDetail(id)
  const { t } = d
  const tr = await getTranslations('controller.console')
  const tab: TenantTab = isTenantTab(sp.tab) ? sp.tab : 'overview'

  // API workspaces (Messaging/Documents only) have no store infrastructure to show or manage.
  const hiddenTabs: TenantTab[] = [
    ...(d.isStore ? [] : (['provisioning', 'infrastructure', 'commerce', 'shipments', 'access', 'certificates', 'numbers'] as TenantTab[])),
    ...(hasService(t, 'messaging') ? [] : (['messaging'] as TenantTab[])),
    // Numbers only with the SMS & WhatsApp add-on.
    ...(d.isStore && !(await showNumbersTab(id)) ? (['numbers'] as TenantTab[]) : []),
  ]
  if (hiddenTabs.includes(tab)) redirect(`/tenants/${id}?tab=overview`)

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4 w-full max-w-full min-w-0">
      <TenantObjectHeader d={d} back={{ href: '/tenants', label: tr('tenantDetail.back') }} section="store" />

      <TenantTabNav
        tenantId={t.id}
        active={tab}
        hidden={hiddenTabs}
        badges={{ kyc: kycDot(d.kycPending, d.isStore ? await complianceAttention(id).catch(() => null) : null, tr('tenantDetail.licenceNeedsOwner')) }}
      />

      <div className="min-w-0">
        {tab === 'overview' && <OverviewTab d={d} {...await ownersOf(id)} />}
        {tab === 'provisioning' && <ProvisioningTab tenant={t} />}
        {tab === 'infrastructure' && <InfrastructureTab d={d} infra={await loadInfraDetail(d)} />}
        {tab === 'commerce' && <CommerceTab tenant={t} {...await commerceData(id, sp, rowRegion(t).currency)} />}
        {tab === 'shipments' && <ShipmentsTab tenantId={t.id} ownDelhivery={t.own_delhivery === true} ownShiprocket={t.own_shiprocket === true} shipments={await shipmentData(id)} />}
        {tab === 'access' && <AccessTab {...await accessData(id)} />}
        {tab === 'certificates' && <CertificatesTab tenant={t} {...await certificatesData(id)} />}
        {tab === 'kyc' && <KycTab tenant={t} kyc={d.kyc} approvals={d.approvals} {...await kycData(t, d.kyc)} />}
        {tab === 'messaging' && hasService(t, 'messaging') && <MessagingTab tenantId={t.id} storeName={t.display_name} />}
        {tab === 'numbers' && d.isStore && <NumbersTab tenantId={t.id} storeName={t.display_name || t.slug} />}
      </div>
    </div>
  )
}

// The licences, the business's KYB (answers, documents, where each service stands) and every document's file and
// automatic check by id: the KYB view leaves out the file, the reviewer and the licences' checks.
async function kycData(t: TenantDetail, kyc: TenantKyc | null) {
  const ownerId = kyc?.owner_id ?? (await tenantOwnerId(t.id).catch(() => null))
  const [documents, rows, record, kyb] = await Promise.all([
    listComplianceDocuments(t.id).catch(() => []),
    listAllDocuments(t.id).catch(() => []),
    getKybRecord(t.id).catch(() => null),
    ownerId
      ? loadKybView(t, ownerId).catch(e => {
          console.error('[kyb] admin view failed', t.id, e?.message || e)
          return null
        })
      : null,
  ])
  const files = Object.fromEntries(rows.map(r => [r.id, { ...docView(r, record), version: r.s3_key, reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at }]))
  return { documents, kyb, files }
}

async function accessData(id: string) {
  const [social, integrations] = await Promise.all([
    getTenantSocialAccounts(id).catch(() => []),
    listIntegrationCredentials(id).catch(() => []),
  ])
  return { social, integrations }
}

async function certificatesData(id: string) {
  const [certs, ca, owners] = await Promise.all([
    listTenantAdminCerts(id).catch(() => []),
    getTenantCa(id).catch(() => null),
    getTenantOwners(id).catch(() => []),
  ])
  // getTenantCa carries caKeyPem, the tenant's CA private key. Only the two display fields cross into the
  // component, so the key cannot ride along into any future client boundary.
  const caSummary = ca ? { subject: ca.subject, expiresAt: ca.expiresAt } : null
  return { certs, ca: caSummary, ownerEmail: owners[0]?.email ?? null }
}

async function commerceData(id: string, sp: Search, currency: string) {
  const tx = pageParam(sp.tp)
  const lp = pageParam(sp.lp)
  const [billing, bank, coupons] = await Promise.all([
    getTenantBilling(id, {
      transactions: { limit: DETAIL_PAGE_SIZE, offset: (tx - 1) * DETAIL_PAGE_SIZE },
      ledger: { limit: DETAIL_PAGE_SIZE, offset: (lp - 1) * DETAIL_PAGE_SIZE },
      currency,
    }).catch(() => null),
    getTenantBankAccount(id).catch(() => null),
    storeCoupons(id).catch(() => []),
  ])
  return {
    billing,
    bank,
    coupons,
    txPage: { page: tx, pageSize: DETAIL_PAGE_SIZE, param: 'tp' },
    ledgerPage: { page: lp, pageSize: DETAIL_PAGE_SIZE, param: 'lp' },
  }
}

// Shipment charges live in the *tenant* DB orders table, which the control-plane detail page does not otherwise
// touch. Resolve the tenant's context by id and read inside it so query() hits the tenant pool. Read-only;
// [] for a tenant with no active infra (e.g. pending provisioning).
async function shipmentData(id: string): Promise<ShipmentRow[]> {
  const ctx = await lookupTenantContextById(id).catch(() => null)
  if (!ctx) return []
  return runWithTenantContext(ctx, async () => {
    const rows = await queryMany<ShipmentRow>(
      `SELECT id, order_number, awb_number, shipping_provider, payment_mode, shipment_status,
              shipping_amount, delhivery_billed_amount, delhivery_extra_charge, delhivery_billed_at
         FROM orders
        WHERE awb_number IS NOT NULL
        ORDER BY COALESCE(delhivery_billed_at, created_at) DESC
        LIMIT 100`
    ).catch(() => [])
    return rows
  }).catch(() => [])
}

// The KYC tab's dot: red when a licence is rejected or expired, yellow while the KYC, a service or a licence waits on Jeffi.
function kycDot(kycPending: boolean, licences: 'action' | 'review' | null, actionTitle: string) {
  if (licences === 'action') return <span title={actionTitle} className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block align-middle" />
  if (kycPending || licences === 'review') return <span className="w-1.5 h-1.5 rounded-full bg-yellow-500 inline-block align-middle" />
  return null
}

/** The customer's owners, each with their other businesses (one person, several businesses). */
async function ownersOf(id: string) {
  const owners = await getTenantOwners(id).catch(() => [])
  const others = await otherBusinessesOf(id, owners.map(o => o.id)).catch(() => ({}))
  return { owners, others }
}
