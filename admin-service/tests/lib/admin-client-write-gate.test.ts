import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import glob from 'fast-glob'

/**
 * A read-only member must not be offered an action they cannot take. The endpoints already
 * refuse the write (admin-write-scope-audit), so this is the UX half: every admin client
 * component that fires a mutating request gates its controls through AdminScopesContext
 * (useCanWrite / RequireWrite, or useCanUseAi / RequireAi, which also require the write scope).
 *
 * The allowlist is for components where a tenant :write scope is the wrong gate — a member
 * acting on their own identity or session, the owner-only team/service-account surfaces, and
 * the platform control plane (host + isPlatformAdmin), plus read-only views whose only
 * mutating call is an export or filter persist.
 */
const ALLOWED_WITHOUT_CLIENT_GATE = new Set([
  // Auth / self-service: the member is proving who they are or acting on themselves.
  'admin-service/src/app/(admin)/admin/login/page.tsx',
  'infra/shared/store-core/src/components/admin/AdminSessionController.tsx',
  'infra/shared/store-core/src/components/admin/AccessDenied.tsx',
  'infra/shared/store-core/src/components/admin/TwoFactorCard.tsx',
  'infra/shared/store-core/src/components/admin/MobileNumberCard.tsx',
  // Confirming it's the member (passkey or authenticator) before a sensitive change the route then gates.
  'infra/shared/store-core/src/components/admin/security/StepUpGuard.tsx',
  // The platform sign-in policy editor: only the controller renders it (Team & access write), not a tenant :write scope.
  'infra/shared/store-core/src/components/admin/security/AuthPolicyCard.tsx',
  'infra/shared/store-core/src/components/admin/AdminSupportChat.tsx',
  // The member approving their own CLI login and revoking their own tokens (owners: anyone's).
  'admin-service/src/app/(admin)/admin/cli/authorize/AuthorizeClient.tsx',
  'admin-service/src/app/(admin)/admin/settings/_components/CliTokensPanel.tsx',
  // Self-service: marks the member's own notification bell read; no scoped record mutation.
  'infra/shared/store-core/src/components/admin/NotificationBell.tsx',
  // Self-service: the member's own saved filter views. Sharing one is offered only when the
  // server reports the list's :write scope (canShare), which the routes enforce again.
  'infra/shared/store-core/src/components/admin/kit/saved-views.tsx',
  // Self-service: the member's own columns per list (saved with the list's read scope), and the
  // read-only POST that fetches the extra columns' values of the rows on screen.
  'infra/shared/store-core/src/components/admin/kit/columns-menu.tsx',
  'infra/shared/store-core/src/components/admin/kit/own-columns.tsx',
  // Self-service: the member's own Analytics dashboards (create, rename, dates, filters, widgets) need only
  // dashboard:read, and a shared one is changed only with the server's canEdit. Sharing is gated on
  // useCanWrite('dashboard') in AnalyticsClient and ShareDialog, and the routes check dashboard:write.
  'admin-service/src/app/(admin)/admin/analytics/_components/DashboardDialogs.tsx',
  'admin-service/src/app/(admin)/admin/analytics/_components/DashboardView.tsx',
  // The standard Export: its only mutating calls stream an export and save the member's own presets.
  'infra/shared/store-core/src/components/admin/export/ExportDialog.tsx',
  // Self-service tasks: the member's own dashboard layout, own email notices and own reminders; those routes
  // (tasks/preferences, tasks/issues/[ref]/reminders, tasks/reminders/[id]) touch only the caller's rows.
  'admin-service/src/app/(admin)/admin/tasks/_components/dashboard/DashboardClient.tsx',
  'admin-service/src/app/(admin)/admin/tasks/_components/settings/NotificationSettings.tsx',
  'admin-service/src/app/(admin)/admin/tasks/_components/issue/WatchersReminders.tsx',
  // An enquiry's answer by WhatsApp or mail and its reminder: EnquiryAsk and EnquiryWork open them only with
  // useCanWrite('customers' | 'mailer' | 'tasks') beside enquiries; TextOnWhatsAppButton gates the first on a record.
  'infra/shared/store-core/src/components/admin/whatsapp/WhatsAppTextDialog.tsx',
  'admin-service/src/app/(admin)/admin/enquiries/[id]/_components/MailBuyerDialog.tsx',
  'admin-service/src/app/(admin)/admin/enquiries/[id]/_components/RemindDialog.tsx',
  // The sites enquiries come from: SourcesClient hands both its useCanWrite('enquiries').
  'admin-service/src/app/(admin)/admin/enquiries/sources/_components/NotifyCard.tsx',
  'admin-service/src/app/(admin)/admin/enquiries/sources/_components/SourceCard.tsx',
  // The shipping bill of an export: the order page hands it its own orders:write.
  'admin-service/src/app/(admin)/admin/orders/[id]/_components/ExportPapers.tsx',
  // Platform control plane: gated by host + isPlatformAdmin, not a tenant scope.
  'controller-service/src/components/admin/ecom/tabs/KycActionButtons.tsx',
  // Approve or reject one licence in the KYC tab: its review route checks isPlatformAdmin.
  'controller-service/src/components/admin/ecom/tabs/ComplianceDocRow.tsx',
  // "Run checks again" in the KYC tab: its recheck route checks isPlatformAdmin.
  'controller-service/src/components/admin/ecom/tabs/KybRecheckButton.tsx',
  'controller-service/src/components/admin/ecom/TenantActions.tsx',
  'controller-service/src/components/admin/ecom/PurgeCustomerButton.tsx',
  'controller-service/src/components/admin/ecom/detail/AccountModeToggle.tsx',
  'controller-service/src/components/admin/ecom/detail/DeliveryModeToggle.tsx',
  'controller-service/src/components/admin/ecom/detail/UpiModeToggle.tsx',
  'controller-service/src/components/admin/ecom/detail/UnlimitedWalletToggle.tsx',
  // Outreach skill editor and preview (platform control plane): their only POSTs validate or render a draft on
  // ecom_outreach:read routes that write nothing; saving goes through the parent's useCanWrite('ecom_outreach:write').
  'controller-service/src/app/(controller)/controller/workflows/SkillEditor.tsx',
  'controller-service/src/app/(controller)/controller/workflows/SkillPreview.tsx',
  // A store's / the flagship's SMS & WhatsApp numbers: rendered only for the platform administrator (ecom → store →
  // Numbers, isPlatformAdmin) and the flagship's administrator (Settings → Numbers); both endpoints check that role.
  'infra/shared/store-core/src/components/admin/messaging/SenderCard.tsx',
  // Buys / releases a store's or the flagship's numbers in the platform's Twilio account: platform administrator only
  // (store → Numbers, flagship Settings → Numbers); every /api/admin/ecom/[tenantId]/numbers handler checks isPlatformAdmin.
  'infra/shared/store-core/src/components/admin/messaging/NumberBuyPanel.tsx',
  // DNS re-sync for a tenant: platform-admin only (isPlatformAdmin), same as the sibling toggles.
  'controller-service/src/components/admin/ecom/detail/DnsResyncButton.tsx',
  'controller-service/src/components/admin/ecom/detail/ReconcileButton.tsx',
  'controller-service/src/components/admin/ecom/detail/PayoutSetupButton.tsx',
  'controller-service/src/components/admin/ecom/detail/CertsTable.tsx',
  'controller-service/src/components/admin/ecom/detail/WalletCredit.tsx',
  'controller-service/src/components/admin/ecom/tabs/ShipmentCorrection.tsx',
  'controller-service/src/components/admin/ecom/tabs/BillingReconcile.tsx',
  'controller-service/src/components/admin/ecom/tabs/MessagingTab.tsx',
  'controller-service/src/components/admin/ecom/tabs/ServiceApprovals.tsx',
  // Google Ads manager view (unlink): the page redirects non-platform admins and the API is isPlatformAdmin-only.
  'controller-service/src/app/(controller)/controller/google-ads/ManagedAccountsClient.tsx',
  // Stock image keys (platform owner only): the route needs settings:write on the controller host, and the card's
  // controls follow ProvidersPage's useCanWrite('settings:write'), passed down as canWrite.
  'infra/shared/store-core/src/components/admin/providers/StockImagesCard.tsx',
  // Owner-only: gated on isPlatformOwner, which no tenant scope expresses.
  'infra/shared/store-core/src/components/admin/CreateAdminForm.tsx',
  'infra/shared/store-core/src/components/admin/AdminUserActions.tsx',
  // Opened only from AdminUserActions; its issue and revoke routes check isPlatformOwner.
  'infra/shared/store-core/src/components/admin/AdminCertificatesDialog.tsx',
  'infra/shared/store-core/src/components/admin/ServiceAccountRevokeButton.tsx',
  // Owner-only revoke rendered only for owners by service-accounts/_components/ServiceAccountsPanel.tsx (replaced the button above).
  'infra/shared/store-core/src/components/admin/ServiceAccountRowActions.tsx',
  // Its page.tsx redirects anyone without service_accounts:write.
  'admin-service/src/app/(admin)/admin/service-accounts/add/AddServiceAccountForm.tsx',
  // Read-only view; its only POST is an export/filter, not a scoped write.
  'admin-service/src/app/(admin)/admin/audit/AdminAuditClient.tsx',
  // Dashboard shell: its only POST is a fire-and-forget payout reconciliation on mount,
  // not a user action. Each mutating tab (receivables/payables/cod) gates on financial:write.
  'admin-service/src/app/(admin)/admin/financial/FinancialClient.tsx',
  // Gated on the exact :write scope, but through a server-derived canWrite prop
  // (hasScope(role, scopes, '<area>:write') in the page) rather than the client context.
  'admin-service/src/app/(admin)/admin/products/ProductsTableClient.tsx',
  'admin-service/src/app/(admin)/admin/products/_components/ProductsMobileList.tsx',
  'admin-service/src/app/(admin)/admin/invoices/InvoicesClient.tsx',
  'admin-service/src/app/(admin)/admin/quotations/QuotationsClient.tsx',
  // Gated on a canWrite prop the parent derives from the feature's :write scope (social/meta_ads,
  // myntra/ajio), so every save/remove/test-order control is hidden or disabled without it.
  'infra/shared/store-core/src/components/admin/MetaAppCard.tsx',
  'infra/shared/store-core/src/components/admin/marketplace/ConnectPanel.tsx',
  // Field-map editor: FieldMapDialog passes canWrite from useCanWrite(<channel>:write); every control and Save follow it.
  'infra/shared/store-core/src/components/admin/channels/FieldMapEditor.tsx',
  // Its Add category upload renders only when FieldMapDialog passes canWrite (useCanWrite(<channel>:write)).
  'infra/shared/store-core/src/components/admin/channels/FieldMapRail.tsx',
  // Listed stock: ChannelProducts makes it a field, with the bulk button and dialog, only under useCanWrite(<channel>:write).
  'infra/shared/store-core/src/components/admin/channels/ListedStock.tsx',
  // Brand EAN sheet import: CatalogBarcodesPanel renders it only under useCanWrite('products:write').
  'infra/shared/store-core/src/components/admin/barcodes/SheetImport.tsx',
  // Meta Ads wizard ad step: CampaignWizard renders nothing without useCanWrite('meta_ads_campaigns'); its only POST is AI copy, behind the parent's canAi.
  'admin-service/src/app/(admin)/admin/meta-ads/_components/wizard/StepAd.tsx',
  // Gated by a server-derived `canWrite` prop that wraps the RowActions ({canWrite && <RowActions/>}).
  'infra/shared/store-core/src/components/admin/CouponTableRow.tsx',
  // Gated on a server-derived canWrite prop (hasScope(role, scopes, 'service_accounts:write')
  // in the page), passed in and used to gate every action — same pattern as the siblings above.
  'admin-service/src/app/(admin)/admin/service-accounts/_components/ServiceAccountsMobileList.tsx',
  // Read-only document/label exports (GET/PDF); no record mutation to gate.
  'admin-service/src/app/(admin)/admin/packing-slips/PackingSlipsClient.tsx',
  'admin-service/src/app/(admin)/admin/packing-slips/_components/order-documents.tsx',
  'admin-service/src/app/(admin)/admin/labels/LabelsClient.tsx',
  'infra/shared/store-core/src/components/admin/BatchSerialLabelPicker.tsx',
  'admin-service/src/app/(admin)/admin/products/_components/ProductLabelModal.tsx',
  // Shared modal committed via a parent-owned onConfirm — the gate sits on each caller's
  // open control (cash-sale, quotations, invoices, order status), not the modal.
  'infra/shared/store-core/src/components/admin/BatchPickerModal.tsx',
  // Approve and Reject carry the scope the payments route names: financial:write, or orders:write in a store abroad whose
  // plan has no Finance (lib/payments/bank-transfer/access.ts). The route checks it again.
  'admin-service/src/app/(admin)/admin/financial/upi/BankProofReview.tsx',
  // UPI QR dialog: opened only by an already-gated create (invoice, quotation convert, cash sale); its cancel and
  // new-QR calls act on that intent and the routes re-check the kind's :write scope (QR_INTENT_SCOPE).
  'infra/shared/store-core/src/components/admin/payments/QrPaymentDialog.tsx',
  // Shared "Fill from scenario" dialog — the opener is only rendered when the caller
  // passes canUseScenarioFill (useCanWrite('templates') / server-derived canEdit), and
  // the applyFill callback lives in the parent editor. Same pattern as BatchPickerModal.
  'infra/shared/store-core/src/components/admin/messaging-templates/ScenarioFillDialog.tsx',
  // Draft merge dialog: opens only from a publish the caller already gated (draft editors, the drafts list's Publish).
  'infra/shared/store-core/src/components/admin/drafts/MergeDialog.tsx',
  // Mutation lives in the parent form; this is a field editor feeding onChange.
  'infra/shared/store-core/src/components/admin/LineItemsSection.tsx',
  // Image-URL field feeding onChange; its upload POST is a CDN asset write the server gates on the
  // parent form's :write scope (uploads/image EDIT_SCOPES). The record mutation lives in the parent.
  'infra/shared/store-core/src/components/admin/ImageUrlInput.tsx',
  // Approve/Reject render only when the page passes a server-derived canWrite for the record.
  'infra/shared/store-core/src/components/admin/replies/RecordReplies.tsx',
  // Setup-guide pieces: the store guide hands ManualControls its server-derived canWrite; PlatformApps is the
  // controller's (owner-only host, administrator session).
  'infra/shared/store-core/src/components/admin/setup/guide-parts.tsx',
  // Team & access > Cloud access: request, approve, reject and revoke render only with the page's server-derived
  // canWrite (controllerPageScope('team:write')); every route re-checks team:write (approve/reject also administrator).
  'controller-service/src/app/(controller)/controller/team/AccessGrantsClient.tsx',
  'controller-service/src/app/(controller)/controller/team/AccessPanel.tsx',
  // Team & access > Roles: the edit controls render only with the server-derived canEdit (canEditRoles: administrator
  // with team:write); PATCH …/team/roles/[role] re-checks it.
  'controller-service/src/app/(controller)/controller/team/RolesMatrix.tsx',
  // Self-service: the member approving or refusing their own terminal's sign-in (any member; the route checks).
  'controller-service/src/app/(controller)/controller/cli/approve/ApproveClient.tsx',
  // Team & access > Dev credentials: controls follow the route's canWrite / canManage (devcreds:write, team:write),
  // which every handler checks again.
  'controller-service/src/app/(controller)/controller/team/dev-credentials/DevCredentialsClient.tsx',
  // Gated on the stricter isSuperAdmin, which no tenant :write scope expresses.
  'infra/shared/store-core/src/components/admin/CustomerTagDefinitionsCard.tsx',
  // Marketing > Campaigns: the clients pass canWrite from useCanWrite('marketing'). The lists, the scenarios with their pause
  // and conversions take it as a prop, TestSendPanel renders only with it, and StepEditor's AI buttons hide when the editor is
  // read-only.
  'controller-service/src/app/(controller)/controller/marketing/campaigns/_components/DatasetList.tsx',
  'controller-service/src/app/(controller)/controller/marketing/campaigns/_components/PauseSetting.tsx',
  'controller-service/src/app/(controller)/controller/marketing/campaigns/_components/ScenarioList.tsx',
  'controller-service/src/app/(controller)/controller/marketing/campaigns/_components/StepEditor.tsx',
  'controller-service/src/app/(controller)/controller/marketing/campaigns/_components/TestSendPanel.tsx',
  'controller-service/src/app/(controller)/controller/marketing/campaigns/_components/UnsubscribeList.tsx',
  // Marketing > Google Ads: the page passes canWrite from hasControllerScope(me, 'marketing:write'); the builder opens
  // only from a button shown with it. Every route checks marketing:write again.
  'controller-service/src/app/(controller)/controller/marketing/google-ads/EcomGoogleAdsClient.tsx',
  'controller-service/src/app/(controller)/controller/marketing/google-ads/_components/CampaignBuilder.tsx',
  'controller-service/src/app/(controller)/controller/marketing/google-ads/_components/ConnectionPanel.tsx',
  'controller-service/src/app/(controller)/controller/marketing/google-ads/_components/ConversionsView.tsx',
  'controller-service/src/app/(controller)/controller/marketing/google-ads/_components/ReportViews.tsx',
  // Marketing > Meta Ads: same as Google Ads (canWrite from hasControllerScope(me, 'marketing:write')); every route checks it.
  'controller-service/src/app/(controller)/controller/marketing/meta-ads/EcomMetaAdsClient.tsx',
  'controller-service/src/app/(controller)/controller/marketing/meta-ads/_components/CampaignBuilder.tsx',
  'controller-service/src/app/(controller)/controller/marketing/meta-ads/_components/ConnectionPanel.tsx',
  'controller-service/src/app/(controller)/controller/marketing/meta-ads/_components/ReportViews.tsx',
  // Finance > Receivables: opens only from the row's "Mark paid", which ReceivablesTab shows with useCanWrite('orders:write').
  'admin-service/src/app/(admin)/admin/financial/_components/MarkPaidDialog.tsx',
  // Pieces of a marketplace return: opens only from the returns list's check actions, hidden without useCanWrite(`${channel}_orders`).
  'infra/shared/store-core/src/components/admin/marketplace/ReturnPiecesCheck.tsx',
  // eBay's categories in the connect panel, which passes canWrite from useCanWrite(channel).
  'infra/shared/store-core/src/components/admin/marketplace/EbayCategories.tsx',
  // Workflows > Shops and Previews: both dialogs open only from actions the pages show with useCanWrite('ecom_outreach:write').
  'controller-service/src/app/(controller)/controller/workflows/previews/MakePreview.tsx',
  'controller-service/src/app/(controller)/controller/workflows/shops/FindShops.tsx',
  // Templates > Submit all: opens only from the button TemplatesClient shows with useCanWrite('templates').
  'controller-service/src/app/(controller)/controller/templates/_components/SubmitAllDialog.tsx',
  // A contact's do-not-disturb check: ContactDetailClient hands it useCanWrite('ecom_outreach:write').
  'controller-service/src/app/(controller)/controller/workflows/DndCheck.tsx',
  // Promote dialog: opens only from PostGroup's button, shown with useCanWrite('social') and 'meta_ads_campaigns'; the route checks both.
  'infra/shared/store-core/src/components/admin/social/PromoteDialog.tsx',
  // Pricing > Countries: the draft dialog opens only from CountryPricesClient's row action with scope ecom_billing:write;
  // the currencies charged and the export LUT follow the server's canDecide (the founder), and the route refuses anyone else.
  'controller-service/src/app/(controller)/controller/pricing/CountryDraftDialog.tsx',
  'controller-service/src/app/(controller)/controller/pricing/CountryBillingSettings.tsx',
  // Same customer?: Merge and Undo are grey without the server's mayMerge (founder and platform admins,
  // lib/customers/merge-access), and the merge dialog opens only from that Merge; both routes check it again.
  'controller-service/src/components/admin/ecom/SameCustomers.tsx',
  'controller-service/src/components/admin/ecom/MergeCustomers.tsx',
])

function mutatingClientComponents(): string[] {
  const files = glob.sync(['admin-service/src/app/\\(admin\\)/admin/**/*.tsx', 'controller-service/src/app/\\(controller\\)/controller/**/*.tsx', '{infra/shared/store-core,controller-service}/src/components/admin/**/*.tsx'], {
    cwd: process.cwd(),
  })
  const out: string[] = []
  for (const f of files) {
    const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8')
    if (!/['"]use client['"]/.test(src)) continue
    if (!/method: *['"](POST|PATCH|PUT|DELETE)['"]/.test(src)) continue
    out.push(f)
  }
  return out
}

function ungatedMutatingComponents(): string[] {
  return mutatingClientComponents()
    .filter(f => !ALLOWED_WITHOUT_CLIENT_GATE.has(f))
    .filter(f => {
      const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8')
      // A gate is: the client scope hooks/components, OR a RowActions action carrying a
      // `scope: '<area>:write'` descriptor (RowActions hides scoped actions via useCanWrite).
      return !(
        /useCanWrite\(|RequireWrite\b|useCanUseAi\(|RequireAi\b|useHasScope\(['"][^'"]+:write['"]\)/.test(src) ||
        /scope: *['"][^'"]+:write['"]/.test(src)
      )
    })
    .sort()
}

describe('every mutating admin view gates its actions on a write scope', () => {
  it('reads a meaningful number of components (guards the glob)', () => {
    expect(mutatingClientComponents().length).toBeGreaterThanOrEqual(126)
  })

  it('leaves no mutating view without a client-side write gate', { timeout: 30_000 }, () => {
    expect(ungatedMutatingComponents()).toEqual([])
  })
})
