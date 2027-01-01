// @vitest-environment node
//
// A store from sign-up to open, on real databases: the application is submitted and approved through the real routes,
// then every step of the build runs, loading the real store schema into a database made for it. Only what lies outside
// is stood in for: AWS and the cluster (the stub provider), Razorpay Route, the courier's API and mails.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { apiRequest, endPool, makeOwnerSession } from '../../../infra/shared/store-core/integration-tests/db/helpers'

let ownerSid = ''
vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (n: string) => (n === 'owner_sid' ? { value: ownerSid } : undefined) }),
  headers: async () => new Headers(),
}))
vi.mock('next/server', async orig => ({ ...(await orig<object>()), after: () => {} }))
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (_m: { to: string; subject: string }) => ({ messageId: 'e2e' })) }))
vi.mock('nodemailer', () => ({ default: { createTransport: () => mail }, createTransport: () => mail }))
vi.mock('@/lib/auth/jwt', async orig => ({ ...(await orig<object>()), authenticateAdmin: async () => ({ adminId: null, role: 'administrator', scopes: [], email: 'e2e@jeffi.test' }) }))
const trigger = vi.hoisted(() => ({ triggerProvisioning: vi.fn(async () => ({ ok: true })) }))
vi.mock('@controller/lib/provisioning/trigger', async orig => ({ ...(await orig<object>()), ...trigger }))
const route = vi.hoisted(() => ({ createLinkedAccount: vi.fn(async () => 'acc_e2e'), createRouteStakeholder: vi.fn(async () => 'sth_e2e'), configureRouteSettlement: vi.fn(async () => ({ ok: true })) }))
vi.mock('@/lib/payments/razorpay-route', async orig => ({ ...(await orig<object>()), ...route }))
const cluster = vi.hoisted(() => ({ get: vi.fn(async () => null), apply: vi.fn(async () => undefined), list: vi.fn(async () => []), listAll: vi.fn(async () => []), remove: vi.fn(), patchMerge: vi.fn() }))
vi.mock('@/lib/k8s/client', () => cluster)
vi.mock('@/lib/k8s/tenant-compute', async orig => ({
  ...(await orig<object>()),
  ensureTenantNodes: async () => ({ ready: true, instances: {} }),
  ensureNodeDbVolume: async () => ({ attached: true, detail: 'attached' }),
  postgresPodReady: async () => true,
}))
vi.mock('@/lib/shared/ec2-client', () => ({ describeTenantDbVolume: async () => null }))
vi.mock('@controller/lib/provisioning/tenant-db-secret', () => ({ getOrCreateTenantDbPassword: async () => 'pw', getOrCreateTenantDbAppPassword: async () => 'app-pw' }))
vi.mock('@controller/lib/provisioning/node-app-role', () => ({ ensureStoreAppRole: async () => undefined }))
// The store's own server is this Postgres: its database is the one made below.
const store = vi.hoisted(() => ({ open: null as null | (() => Promise<unknown>) }))
vi.mock('@controller/lib/provisioning/tenant-admin-pool', async orig => ({
  ...(await orig<object>()),
  tenantAdminPool: () => store.open!(),
  withTenantAdminPool: async (_t: unknown, fn: (p: any) => unknown) => {
    const p = (await store.open!()) as { end: () => Promise<void> }
    try {
      return await fn(p)
    } finally {
      await p.end()
    }
  },
}))

const INDIA = (slug: string, owner: string) => ({
  planSlug: 'basic', displayName: 'Asha Handlooms', slug, ownerName: 'Asha', businessName: 'Asha Traders', businessType: 'partnership', entityType: 'partnership',
  pan: 'AAPFU0939F', businessAddress: '1 MG Road, Mumbai, Maharashtra 400001', addressLine: '1 MG Road', city: 'Mumbai', state: 'Maharashtra', pincode: '400001',
  authorizedName: 'Asha', authorizedDesignation: 'Partner', gstRegistered: true, gstNumber: '27AAPFU0939F1ZV',
  kybDocs: { pan_card: { s3Key: `kyc/${owner}/pan_card/p.pdf`, fileName: 'pan.pdf' }, gst_cert: { s3Key: `kyc/${owner}/gst_cert/g.pdf`, fileName: 'gst.pdf' } },
  warehouse: { originPincode: '400001', pickupLocation: `Godown ${slug}`, sellerName: 'Asha', sellerPhone: '9876543210', sellerAddress: '1 MG Road, Mumbai' },
  mobile: '9876543210', legalsAccepted: true, compliance: { answers: { restricted: false, import: false } },
})
const GERMANY = (slug: string, owner: string) => ({
  planSlug: 'basic', displayName: 'Fischer', slug, ownerName: 'Lena Fischer', region: { country: 'DE', currency: 'EUR' }, businessName: 'Fischer Handel GmbH',
  businessAddress: 'Invalidenstraße 1, Berlin, 10115, Germany', addressLine: 'Invalidenstraße 1', city: 'Berlin', pincode: '10115', taxId: '123456789', authorizedName: 'Lena Fischer',
  kybDocs: { photo_id: { s3Key: `kyc/${owner}/photo_id/id.pdf`, fileName: 'id.pdf' }, address_proof: { s3Key: `kyc/${owner}/address_proof/bill.pdf`, fileName: 'bill.pdf' } },
  warehouse: { originPincode: '10115', pickupLocation: 'Lager', sellerPhone: '+49301234567', sellerAddress: 'Invalidenstraße 1, Berlin, 10115, Germany' },
  mobile: '+4915112345678', legalsAccepted: true, compliance: { answers: { restricted: false } },
})

describe.skipIf(!API_DB_ENABLED)('a store from sign-up to open', { timeout: 120_000 }, () => {
  const tag = uniqueSuffix()
  const made: { owners: string[]; tenants: string[]; databases: string[] } = { owners: [], tenants: [], databases: [] }
  let cp: Pool
  let plan = false
  let prices: string[] = []
  const courier = vi.fn(async (..._a: unknown[]) => new Response(JSON.stringify({ success: true }), { status: 200 }))

  beforeAll(async () => {
    requireTestDb()
    Object.assign(process.env, { PROVISIONING_COMPUTE: 'k8s', CLUSTER_INGRESS_IP: '198.51.100.7', DELHIVERY_API_KEY: 'made-up', INTL_SIGNUPS_ENABLED: 'true', SOCIAL_TOKEN_ENC_KEY: Buffer.alloc(32, 7).toString('base64') })
    delete process.env.PROVISIONING_PROVIDER
    vi.stubGlobal('fetch', async (url: unknown, init: unknown) => {
      if (String(url).startsWith('https://track.delhivery.com/')) return courier(url, init)
      throw new Error(`nothing else is reached from here: ${url}`)
    })
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    if (!(await cp.query(`SELECT 1 FROM plans WHERE slug = 'basic'`)).rowCount) {
      await cp.query(
        `INSERT INTO plans (slug, name, tier, product, is_active, monthly_price_inr, infra_margin, rds_margin, min_preset, default_preset, min_placement)
         VALUES ('basic', 'Basic', 2, 'store', true, 0, 0.2, 0.2, 'basic', 'basic', 'dedicated')`
      )
      plan = true
    }
    // Basic has no fee of its own: its price is its server's.
    prices = (
      await cp.query(
        `INSERT INTO compute_prices (code, kind, label, vcpu, memory_mib, usd_hourly, usd_gb_month, sellable, sort)
         VALUES ('ec2:t4g.small', 'ec2', 't4g.small', 2, 2048, 0.0168, NULL, true, 1), ('ebs:gp3', 'ebs', 'Disk', NULL, NULL, NULL, 0.08, true, 2)
         ON CONFLICT DO NOTHING RETURNING code`
      )
    ).rows.map(r => r.code)
  })

  afterAll(async () => {
    vi.unstubAllGlobals()
    for (const k of ['PROVISIONING_COMPUTE', 'CLUSTER_INGRESS_IP', 'DELHIVERY_API_KEY', 'INTL_SIGNUPS_ENABLED', 'SOCIAL_TOKEN_ENC_KEY']) delete process.env[k]
    for (const d of made.databases) await cp.query(`DROP DATABASE IF EXISTS "${d}" WITH (FORCE)`).catch(() => {})
    await cp.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [made.tenants]).catch(() => {})
    await cp.query(`DELETE FROM owners WHERE id = ANY($1::uuid[])`, [made.owners]).catch(() => {})
    await cp.query(`DELETE FROM compute_prices WHERE code = ANY($1)`, [prices]).catch(() => {})
    if (plan) await cp.query(`DELETE FROM plans WHERE slug = 'basic'`).catch(() => {})
    await endPool()
  })

  /** Applies, is approved with the payment waived, and is built. What the store's own database then holds. */
  async function open(kind: 'in' | 'de' | 'own', application: (slug: string, owner: string) => object) {
    const slug = `e2e-${kind}-${tag}`.toLowerCase().replace(/[^a-z0-9-]/g, '')
    const { sid, owner } = await makeOwnerSession(await import('@/lib/auth/owner-session'), `${slug}@jeffi.test`, 'E2E Owner')
    made.owners.push(owner.id)
    ownerSid = sid
    const reg = await import('@/lib/tenant-registry')
    await reg.saveBankVerification({ ownerId: owner.id, accountNumber: '000111222333', ifsc: 'TEST0000001', holderName: 'E2E Owner', status: 'verified' })

    const { POST: submit } = await import('@controller/app/api/(ecom)/ecom/onboard/submit/route')
    const sent = await submit(await apiRequest('POST', 'https://ecom.localhost/api/ecom/onboard/submit', { body: application(slug, owner.id) }))
    expect([sent.status, await sent.clone().json()]).toEqual([200, expect.anything()])
    const { id } = (await cp.query(`SELECT id, status FROM tenants WHERE slug = $1`, [slug])).rows[0]
    made.tenants.push(id)
    expect((await reg.getTenant(id))!.status).toBe('pending_approval')
    // What the administrator reviews: the business details and every uploaded document.
    const { listKybDocuments } = await import('@controller/lib/kyb/store')
    const docs = await listKybDocuments(id)
    const review = { ...(await reg.getKyc(id))!, docs: docs.map(d => d.doc_type).sort() } as Record<string, unknown>
    const { POST: reviewDoc } = await import('@controller/app/api/(admin)/admin/ecom/kyc/[tenantId]/doc/[docId]/review/route')
    for (const d of docs) {
      const r = await reviewDoc(await apiRequest('POST', `http://localhost/api/admin/ecom/kyc/${id}/doc/${d.id}/review`, { body: { decision: 'approved' } }), { params: Promise.resolve({ tenantId: id, docId: d.id }) })
      expect([d.doc_type, r.status]).toEqual([d.doc_type, 200])
    }

    // Approving with the payment required charges this; without a price it can't.
    const price = Number((await cp.query(`SELECT price_inr_month AS p FROM tenant_compute WHERE tenant_id = $1`, [id])).rows[0]?.p)

    const { POST: approve } = await import('@controller/app/api/(admin)/admin/ecom/kyc/[tenantId]/approve/route')
    const approved = await approve(await apiRequest('POST', `http://localhost/api/admin/ecom/kyc/${id}/approve`, { body: { paymentRequired: false } }), { params: Promise.resolve({ tenantId: id }) })
    expect([approved.status, await approved.clone().json()]).toEqual([200, expect.objectContaining({ ok: true, provisioningStarted: true })])
    expect(trigger.triggerProvisioning).toHaveBeenCalledWith(expect.objectContaining({ action: 'provision', tenantId: id }))

    const database = `jeffi_test_${slug.replace(/-/g, '_')}`
    made.databases.push(database)
    await cp.query(`CREATE DATABASE "${database}"`)
    const { createPgPool } = await import('@/lib/shared/pg-pool')
    const url = new URL(process.env.DATABASE_URL!)
    url.pathname = `/${database}`
    store.open = async () => createPgPool({ connectionString: url.toString(), max: 2 })

    const { StubProvisioningProvider } = await import('@controller/lib/provisioning/stub-provider')
    const { buildTenantSchemaSql, buildTenantSeedSql } = await import('@controller/lib/tenant-migrations-schema')
    const provider = new StubProvisioningProvider(0)
    provider.loadSchema = async () => {
      const p = (await store.open!()) as Pool
      try {
        await p.query(buildTenantSchemaSql())
        const seeds = buildTenantSeedSql()
        if (seeds) await p.query(seeds)
      } finally {
        await p.end()
      }
    }
    await reg.enqueueProvisioning(id)
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    let job: any
    for (let tick = 0; tick < 60; tick++) {
      job = await reg.getProvisioningJob(id)
      if (!job || job.status === 'done' || job.status === 'failed') break
      await advanceProvisioningJob(job, provider)
    }
    expect([job.status, job.last_error]).toEqual(['done', null])
    const own = (await store.open()) as Pool
    try {
      const settings = Object.fromEntries((await own.query(`SELECT key, value FROM site_settings`)).rows.map(r => [r.key, r.value]))
      const warehouses = (await own.query(`SELECT name, pincode, country, is_default FROM warehouses`)).rows
      const pickups = (await own.query(`SELECT name FROM delhivery_pickup_locations WHERE active`)).rows.map(r => r.name)
      return { slug, price, review, tenant: (await reg.getTenant(id))!, resources: job.created_resources, settings, warehouses, pickups }
    } finally {
      await own.end()
    }
  }

  it('in India: open, paid out through Route, with its courier pickup, warehouse and settings', async () => {
    const s = await open('in', INDIA)
    expect(s.tenant.status).toBe('active')
    expect(s.price).toBeGreaterThan(0)
    expect(s.review).toMatchObject({ gst_number: '27AAPFU0939F1ZV', pan: 'AAPFU0939F', docs: ['gst_cert', 'pan_card'] })
    expect(s.tenant.razorpay_linked_account_id).toBe('acc_e2e')
    expect(route.createLinkedAccount).toHaveBeenCalledWith(expect.objectContaining({ streetAddress: '1 MG Road', city: 'Mumbai', postalCode: '400001', ownerPhone: expect.stringContaining('9876543210') }))
    expect(route.configureRouteSettlement).toHaveBeenCalledWith('acc_e2e', expect.objectContaining({ accountNumber: '000111222333' }))
    expect(s.resources).toMatchObject({ delhiveryPickup: 'created', defaultWarehouse: 'created', settingsSeeded: true })
    expect(s.warehouses).toEqual([{ name: `Godown ${s.slug}`, pincode: '400001', country: 'India', is_default: true }])
    expect(s.pickups).toEqual([`Godown ${s.slug}`])
    expect(s.settings).toMatchObject({ business_name: expect.stringContaining('Asha'), store_country: 'IN', store_currency: 'INR' })
  })

  it('in India with its own Razorpay and Delhivery accounts: its pickup is made there, and the payout account is ready for a switch back', async () => {
    vi.clearAllMocks()
    const s = await open('own', (slug, owner) => ({
      ...INDIA(slug, owner),
      ownRazorpay: true,
      razorpayKeyId: 'rzp_test_MadeUpKeyId',
      razorpayKeySecret: 'made-up-key-secret',
      razorpayWebhookSecret: 'made-up-hook-secret',
      ownDelhivery: true,
      delhiveryToken: 'made-up-own-token',
    }))
    expect(s.tenant).toMatchObject({ status: 'active', own_razorpay: true, own_delhivery: true, razorpay_linked_account_id: 'acc_e2e' })
    const pickup = courier.mock.calls.find(([url]) => String(url).includes('/clientwarehouse/create/'))!
    expect((pickup[1] as { headers: Record<string, string> }).headers.Authorization).toBe('Token made-up-own-token')
    expect(s.pickups).toEqual([`Godown ${s.slug}`])
    const saved = (await cp.query(`SELECT provider, config_enc::text AS enc FROM tenant_integration_credentials WHERE tenant_id = $1 ORDER BY provider`, [s.tenant.id])).rows
    expect(saved.map(r => r.provider)).toEqual(['delhivery', 'razorpay'])
    expect(saved.some(r => r.enc.includes('made-up'))).toBe(false)
  })

  it('in Germany: open with its own currency and warehouse, no Route account and no Indian courier', async () => {
    vi.clearAllMocks()
    const s = await open('de', GERMANY)
    expect(s.tenant.status).toBe('active')
    expect(s.review).toMatchObject({ gst_number: null, docs: ['address_proof', 'photo_id'] })
    expect(route.createLinkedAccount).not.toHaveBeenCalled()
    expect(courier).not.toHaveBeenCalled()
    expect(s.warehouses).toEqual([{ name: 'Lager', pincode: '10115', country: 'Germany', is_default: true }])
    expect(s.settings).toMatchObject({ store_country: 'DE', store_currency: 'EUR' })
  })
})
