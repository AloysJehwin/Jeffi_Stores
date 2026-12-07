import { describe, it, expect } from 'vitest'
import { getTranslations } from 'next-intl/server'
import { auditSummaryText, cleanAuditI18n, entityNoun } from '@/lib/admin/audit-summary'

const t = (await getTranslations('admin.core')) as any
const row = (o: Record<string, unknown>) => ({ action: 'update', entity_type: 'product', summary: null, metadata: null, ...o }) as any

describe('entityNoun', () => {
  it('spells an entity code as a lower-case noun', () => {
    expect(entityNoun(t, 'product_variants')).toBe('product variants')
    expect(entityNoun(t, 'something_new')).toBe('something new')
  })
})

describe('auditSummaryText', () => {
  it('renders a new row from its catalog key and params', () => {
    const text = auditSummaryText(t, row({ summary: 'stored', metadata: { i18n: { key: 'invoiceCancelled', params: { number: 'INV-7' } } } }))
    expect(text).toBe('Invoice INV-7 cancelled')
  })

  it('formats plurals, selects and booleans', () => {
    expect(auditSummaryText(t, row({ metadata: { i18n: { key: 'siteBuilderOn', params: { count: 1 } } } }))).toBe('Turned Site Builder on (1 layout imported)')
    expect(auditSummaryText(t, row({ metadata: { i18n: { key: 'siteBuilderPublished', params: { pages: 3, theme: true } } } }))).toBe('Published a Site Builder draft (3 pages, theme)')
    expect(auditSummaryText(t, row({ metadata: { i18n: { key: 'siteBuilderPublished', params: { pages: 2, theme: false } } } }))).toBe('Published a Site Builder draft (2 pages)')
    expect(auditSummaryText(t, row({ metadata: { i18n: { key: 'paymentStatus', params: { override: true, number: 'A1', before: 'pending', after: 'paid' } } } }))).toBe('Payment status override on A1: pending → paid')
    expect(auditSummaryText(t, row({ metadata: { i18n: { key: 'vaultAccess', params: { action: 'revoke', number: 'A1', count: 2 } } } }))).toBe('Revoked vault access on A1 (2 lines)')
    expect(auditSummaryText(t, row({ metadata: { i18n: { key: 'deliveryCharge', params: { kind: 'set', total: 90, quoted: 80, basis: 'calculated', kg: 1.5 } } } }))).toBe('Delivery charge set to ₹90 (quoted ₹80) — calculated at 1.5 kg')
  })

  it('leaves out optional parts when a param is missing', () => {
    expect(auditSummaryText(t, row({ metadata: { i18n: { key: 'stockAdjusted', params: { product: 'Drill', before: 4, after: 9, entered: 'none', scope: 'product' } } } }))).toBe('Adjusted stock for "Drill" from 4 to 9')
    expect(auditSummaryText(t, row({ metadata: { i18n: { key: 'stockAdjusted', params: { product: 'Drill', before: 4, after: 9, entered: '5 kg', scope: 'variant' } } } }))).toBe('Adjusted stock for "Drill" from 4 to 9 (entered 5 kg) (variant)')
  })

  it('names the row entity and falls back to "another admin" for a missing owner', () => {
    expect(auditSummaryText(t, row({ entity_type: 'product', metadata: { i18n: { key: 'draft.started' } } }))).toBe('Started editing product draft')
    expect(auditSummaryText(t, row({ entity_type: 'category', metadata: { i18n: { key: 'draft.discarded', params: { owner: null } } } }))).toBe("Discarded another admin's category draft")
    expect(auditSummaryText(t, row({ entity_type: 'category', metadata: { i18n: { key: 'draft.handedOver', params: { owner: 'Asha' } } } }))).toBe('Handed category draft to Asha')
  })

  it('shows the stored English for an old row or an unknown key', () => {
    expect(auditSummaryText(t, row({ summary: 'Did a thing' }))).toBe('Did a thing')
    expect(auditSummaryText(t, row({ summary: 'Did a thing', metadata: { i18n: { key: 'notAKey' } } }))).toBe('Did a thing')
    expect(auditSummaryText(t, row({ summary: null }))).toBe('')
  })

  describe('rows the audit trigger wrote', () => {
    const auto = (action: string, entity_type: string, summary: string) => row({ action, entity_type, summary, metadata: { auto: true } })

    it('reads the action, table and quoted name back', () => {
      expect(auditSummaryText(t, auto('create', 'products', 'Create products "Hammer"'))).toBe('Created products "Hammer"')
      expect(auditSummaryText(t, auto('delete', 'brands', 'Delete brands "Acme"'))).toBe('Deleted brands "Acme"')
    })

    it('reads a child row with its parent', () => {
      expect(auditSummaryText(t, auto('update', 'product_variants', 'Update product_variants "Red" on "Shirt"'))).toBe('Updated product variants "Red" on "Shirt"')
    })

    it('reads image rows', () => {
      expect(auditSummaryText(t, auto('create', 'product_images', 'Create image for "Shirt"'))).toBe('Created image for "Shirt"')
      expect(auditSummaryText(t, auto('delete', 'variant_images', 'Delete variant image for "Shirt" / Red'))).toBe('Deleted variant image for "Shirt" / Red')
    })

    it('keeps a summary it cannot read, and ignores the pattern on a manual row', () => {
      expect(auditSummaryText(t, auto('update', 'products', 'Something else'))).toBe('Something else')
      expect(auditSummaryText(t, row({ action: 'create', entity_type: 'products', summary: 'Create products "Hammer"', metadata: {} }))).toBe('Create products "Hammer"')
    })
  })
})

describe('sign-in security and server-built rows', () => {
  const said = (key: string, params?: Record<string, string | number>, entity_type = 'admin') => auditSummaryText(t, row({ entity_type, metadata: { i18n: { key, params } } }))

  it('words sign-in events with the factor and surface names', () => {
    expect(said('signIn.failed', { factor: 'totp', surface: 'admin' })).toBe('Failed Authenticator app at sign-in to the admin panel')
    expect(said('signIn.stepUp', { factor: 'passkey' })).toBe('Confirmed with Passkey (step-up)')
    expect(said('signIn.stepUpFailed', { factor: 'email_otp' })).toBe('Failed Email code step-up')
    expect(said('signIn.signedIn', { surface: 'controller', factors: 'email_otp,totp' })).toBe('Signed in to the controller with Email code + Authenticator app')
    expect(said('signIn.order', { order: 'passkey,totp,phone' })).toBe('Sign-in order: Passkey, Authenticator app, Text or WhatsApp code')
    expect(said('signIn.orderDefault')).toBe('Sign-in order: default')
    expect(said('signIn.reset', { target: 'a@b.in' })).toBe('Reset the sign-in methods of a@b.in')
    expect(said('signIn.passkeyAdded', { name: 'Laptop' })).toBe('Added passkey "Laptop"')
    expect(said('signIn.recoveryUsed')).toBe('Used a recovery code to sign in')
  })

  it('shows an unknown method code as written', () => {
    expect(said('signIn.signedIn', { surface: 'admin', factors: 'google,totp' })).toBe('Signed in to the admin panel with google + Authenticator app')
  })

  it('words exports, Google Ads, certificates, billing, wallet and bulk mail', () => {
    expect(said('exported', { rows: '1,20,000', format: 'Excel' }, 'orders')).toBe('Exported 1,20,000 orders to Excel')
    expect(said('exportedCancelled', { rows: '40', format: 'CSV' }, 'product')).toBe('Exported 40 product to CSV (cancelled)')
    expect(said('adsAccountCreatedInvited', { account: '123-456-7890', email: 'o@x.in' }, 'system')).toBe('Created Google Ads account 123-456-7890 under the platform manager and invited o@x.in')
    expect(said('adsAccountUnlinkedDisconnected', { account: '123-456-7890', names: 'A, B' }, 'system')).toBe('Unlinked Google Ads 123-456-7890 from the platform manager; disconnected A, B')
    expect(said('certIssuedRevoked', { serial: '0A', tenant: 'acme', email: 'o@x.in', revoked: '09' }, 'tenant_admin_cert')).toBe('Issued admin certificate 0A for acme to o@x.in; revoked 09')
    expect(said('billingReconciled', { tenant: 'acme', period: '2026-11', summary: '{"ok":2}' }, 'tenant')).toBe('Delhivery billing reconciled for acme (2026-11): {"ok":2}')
    expect(said('walletCredited', { amount: 500, tenant: 'acme' }, 'tenant')).toBe('Wallet credited ₹500 for tenant acme')
    expect(said('walletUnlimitedOff', { tenant: 'acme' }, 'tenant')).toBe('Unlimited wallet withdrawn from tenant acme')
  })

  it('words a bulk mail with its reasons, or without', () => {
    expect(said('bulkMail', { subject: 'Hi', sent: 12, total: 14, reasons: 'noEmail:1,failed:1' }, 'orders')).toBe('Order list email "Hi": Emailed 12 of 14 orders (1 without an email, 1 failed).')
    expect(said('bulkMail', { subject: 'Hi', sent: 1, total: 1, reasons: '' }, 'orders')).toBe('Order list email "Hi": Emailed 1 of 1 order.')
  })
})

describe('cleanAuditI18n', () => {
  it('keeps a short dotted key and plain params', () => {
    expect(cleanAuditI18n({ key: 'signIn.order', params: { order: 'a,b', n: 2, ok: true, none: null } })).toEqual({ key: 'signIn.order', params: { order: 'a,b', n: 2, ok: true, none: null } })
  })

  it('drops what is not well formed', () => {
    expect(cleanAuditI18n(undefined)).toBeUndefined()
    expect(cleanAuditI18n({ key: 'has space' })).toBeUndefined()
    expect(cleanAuditI18n({ key: 'x'.repeat(81) })).toBeUndefined()
    expect(cleanAuditI18n({ key: 'ok', params: { nested: { a: 1 }, list: [1], fine: 'yes' } })).toEqual({ key: 'ok', params: { fine: 'yes' } })
  })
})
