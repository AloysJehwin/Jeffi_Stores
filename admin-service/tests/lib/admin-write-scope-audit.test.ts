import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import glob from 'fast-glob'
import { AI_ACTION_SCOPES } from '@/lib/auth/ai-scope'
import { PRODUCT_CHANNELS, productChannel } from '@/lib/channels/product-channels'
import { QR_INTENT_SCOPE } from '@/lib/payments/qr-intents/types'
import { SCENARIO_DRAFTS } from '@/lib/campaigns/scenario-drafts'
import { ADS_CAMPAIGN_DRAFTS } from '@/lib/google-ads/campaign-drafts'
import { MADS_CAMPAIGN_DRAFTS } from '@/lib/meta-ads/campaign-drafts'
import { channelScopes } from '@/lib/marketplace/channels'

/**
 * Every mutating admin endpoint must gate on a :write scope, so an action is never reachable
 * by a read-only member. Several did not: brochure generation and scan/resolve gated on a read
 * scope, and the merchant family had no gate above it at all.
 *
 * The allowlist is for endpoints where a write scope is genuinely wrong — authentication,
 * a caller acting on their own session or MFA, and machine-to-machine callers that carry a
 * bearer secret instead. Adding to it should need a reason.
 */
const ALLOWED_WITHOUT_WRITE_SCOPE = new Set([
  // Pre-auth or self-service: the caller is proving who they are, or acting on themselves.
  'auth/email-otp/start',
  'auth/email-otp/verify',
  'logout',
  'refresh',
  // Activity heartbeat on the caller's own session: extends its idle window, mutates nothing else.
  'session/heartbeat',
  // Draft presence heartbeat: records that the caller has a draft open (display only); passive,
  // gated on the draft type's read scope like viewing the draft itself.
  'draft-locks/presence',
  'mfa/enroll-start',
  'mfa/enroll-confirm',
  'mfa/verify',
  'mfa/recovery-codes',
  // Sign-in steps (pre-auth, ticket-gated) and the caller's own sign-in methods (Account security).
  'mfa/challenge',
  'mfa/passkey',
  'mfa/enroll-passkey',
  'account/security',
  'account/security/passkeys',
  'account/security/passkeys/[id]',
  'account/security/totp',
  'account/security/step-up',
  'account/mobile/send-otp',
  'account/mobile/verify-otp',
  'sessions/[id]/revoke',
  'sessions/revoke-all',
  // CLI device login: start/poll are pre-auth; approve, token mint/revoke and logout act on the
  // caller's own credentials, and a token never exceeds its holder's grant (api-tokens.ts).
  'cli-auth/start',
  'cli-auth/poll',
  'cli/approve',
  'cli/tokens',
  'cli/tokens/[id]',
  'cli/logout',
  'access-request',
  // Self-service: a member marking their own notification bell read, not a scoped action.
  'notifications/read',
  // Self-service: a member's own saved filter views, gated on the list's read scope; sharing a
  // view with the team checks the list's :write scope (writeScopeOf) in the handler.
  'saved-views',
  'saved-views/[id]',
  // Self-service: a member's own columns per list (PUT), gated on the list's read scope; the values
  // route is a read-only POST (the row ids are a body), held to the list's own conditions.
  'list-columns',
  'list-columns/values',
  // Self-service: a member's own page-tour progress (finish, dismiss, restart); never another admin's rows.
  'tours',
  // Custom dashboards: the query is a read-only POST checked per measure; a member's own dashboards and
  // page layouts. Sharing checks dashboard:write and store-wide page layouts page_defaults:write in the handler.
  'analytics/query',
  'analytics/dashboards',
  'analytics/dashboards/[id]',
  // The standard Export: POST counts or streams a read-only export, PUT/DELETE manage the
  // member's own presets; all gated on the export's read scope.
  'export/[key]',
  // Owner-only team management, gated on isPlatformOwner rather than a scope.
  'users',
  'users/[id]',
  'users/[id]/revoke-sessions',
  'users/[id]/resend-certificate',
  'users/[id]/certificates',
  'users/[id]/certificates/[certId]',
  // Platform control plane: gated by host and isPlatformAdmin in middleware.
  'ecom/kyc/[tenantId]/approve',
  'ecom/kyc/[tenantId]/reject',
  // Per-licence review (approve or reject one compliance document): isPlatformAdmin, like approve and reject.
  'ecom/kyc/[tenantId]/doc/[docId]/review',
  // Run the automatic checks on a store's documents again: isPlatformAdmin, like approve and reject.
  'ecom/kyc/[tenantId]/kyb/recheck',
  // Platform-admin tenant billing controls (admin.jeffistores.in): gated on isPlatformAdmin,
  // which is strictly stronger than any :write scope, so a read-only member can never reach them.
  'ecom/[tenantId]/account-mode',
  'ecom/[tenantId]/upi-mode',
  'ecom/[tenantId]/messaging-senders/[channel]',
  'ecom/[tenantId]/numbers',
  'ecom/[tenantId]/delivery-mode',
  'ecom/[tenantId]/shipments/[orderId]/correct',
  // Revoke a tenant admin certificate — platform-owner only (isPlatformAdmin), same as the other
  // ecom/[tenantId] controls above.
  'ecom/[tenantId]/certs/revoke',
  // Re-apply a tenant's DNS host set to its plan tier — platform-admin only (isPlatformAdmin).
  'ecom/[tenantId]/dns/resync',
  // Settle a tenant's captured-but-unsettled payments — platform-admin only (isPlatformAdmin).
  'ecom/[tenantId]/reconcile-settlements',
  // Set up a tenant's Razorpay payout account again — platform-admin only (isPlatformAdmin).
  'ecom/[tenantId]/payout-account',
  // Platform-admin shipping-wallet controls (admin.jeffistores.in): manual credit + Delhivery
  // billing reconcile — gated on isPlatformAdmin, stronger than any tenant :write scope.
  'ecom/[tenantId]/wallet',
  'ecom/[tenantId]/wallet/reconcile-billing',
  // Tenant self-recharge GET returns the wallet; its POST is a 403 stub (manual credits are a
  // platform op) — it writes nothing. The real top-up is financial/wallet/topup (delhivery:write).
  'financial/wallet/recharge',
  // Hard-delete of a deprovisioned tenant — gated on isPlatformAdmin (platform super-admin),
  // which is strictly stronger than any :write scope, so a read-only member can never reach it.
  'ecom/customers/[id]/purge',
  // Approve/reject a tenant's Messaging/Documents service — /api/admin/ecom/* is isPlatformAdmin-only
  // in middleware, same as the kyc + purge controls above.
  'ecom/customers/[id]/services',
  // Unlink a store's Google Ads account from the platform manager: isPlatformAdmin-only, like the ecom controls above.
  'ecom/google-ads/[customerId]',
  // Closes the caller's OWN editor session (admin_id must match); opening one is gated on the
  // resource's :write scope, so a read-only member never holds a session to close.
  'editor-sessions/[id]/close',
  // Renders a preview; writes nothing.
  'orders/[id]/send-customer-mail/preview',
  // Delivery-estimate preview: computes a date from posted draft settings; writes nothing.
  'edd-settings/preview',
  // Daily ops email preview from the posted draft settings; writes nothing.
  'site-controls/ops-email/preview',
  // Outreach skill files: validate and render a posted draft (ecom_outreach:read, platform admin); write nothing.
  'ecom/outreach/skills/validate',
  'ecom/outreach/skills/preview',
  // Outreach list set-up checks: parse an uploaded file, or read a Google Sheet's headers; write nothing.
  'ecom/outreach/lists/preview',
  'ecom/outreach/lists/sheet',
  // Workflow editor: evaluates one expression against posted run data for the live preview; writes nothing.
  'ecom/outreach/workflows/[id]/items/expression',
  // Before a start: where the typed numbers stand for do-not-disturb. A POST so no number is in the URL; writes nothing.
  'ecom/outreach/executions/dnd',
  // Pre-auth: proves identity before any session exists.
  'auth/google',
  // Mints a token whose scopes are filtered to a subset of the caller's own — cannot escalate.
  'token/generate',
  // Cron Jobs self-service (Audit > Cron Jobs tab): a store toggling its OWN scheduled job on/off,
  // gated on audit:read — the read-tier sibling of cron/trigger (which is CRON_SECRET-exempt above).
  // It writes only this store's own cron_enabled_* flag; no cross-tenant or privileged effect.
  'cron/config',
  // Support chat on screen: presence beats, read receipts and translation into the viewer's own
  // language. They record what this member saw; anyone who can read the chat may do them.
  'support/sessions/[sessionId]/heartbeat',
  'support/sessions/[sessionId]/receipts',
  'support/sessions/[sessionId]/translate',
  // WhatsApp's per-message Translate: caches the message in the reader's chosen language, nothing else.
  'whatsapp/chats/[sessionId]/messages/[messageId]/translate',
  // Batch translation of the chat's messages, and a draft reply in the customer's language: both cache or return text, nothing is sent.
  'whatsapp/chats/[sessionId]/translate',
  'whatsapp/chats/[sessionId]/translate-reply',
  // The same for the owners' support chat in the controller: messages in the reader's language, a draft in the owner's.
  'ecom/support/people/[id]/translate',
  // The member's own chat language and closed handover notes, like their own session or MFA.
  'support/preferences',
  // Task tracker self-service on tasks:read: watching an issue, the caller's own reminders and notification
  // preferences. The libs write only the caller's rows.
  'tasks/issues/[ref]/watch',
  'tasks/issues/[ref]/reminders',
  'tasks/reminders/[id]',
  'tasks/preferences',
  // Approving a customer's reply: decideAsAdmin checks the scenario's record :write scope
  // (orders, quotations, invoices, business_rfqs, subscriptions) before acting.
  'replies/actions/[id]',
  // UPI QR intents: hasScope(..., QR_INTENT_SCOPE[kind]), a map whose values are all :write (pinned below).
  'payments/qr-intents',
  'payments/qr-intents/[id]/cancel',
])

// Handlers (route:METHOD) in a route file whose other handlers are gated, where this one's gate lives in a lib
// helper the route only delegates to, or where a :write scope is genuinely wrong. Each needs a reason.
const ALLOWED_HANDLERS_WITHOUT_WRITE_SCOPE = new Set([
  // json-drafts (lib/admin/json-drafts): POST/PATCH/DELETE call requireAdminScope(request, config.writeScope);
  // both configs' writeScope are :write (pinned below).
  'campaigns/scenarios/drafts:POST',
  'campaigns/scenarios/drafts/[id]:PATCH',
  'campaigns/scenarios/drafts/[id]:DELETE',
  'google-ads/campaign-drafts:POST',
  'google-ads/campaign-drafts/[id]:PATCH',
  'google-ads/campaign-drafts/[id]:DELETE',
  'meta-ads/campaign-drafts:POST',
  'meta-ads/campaign-drafts/[id]:PATCH',
  'meta-ads/campaign-drafts/[id]:DELETE',
  // handleUpiVpaPut (lib/payments/upi/settings) checks hasScope(..., 'financial:write') and isPlatformOwner.
  'integrations/upi/vpa:PUT',
  // Platform administrator only (isPlatformAdmin) and requireAdminScope(req, 'templates:write') for every method but
  // GET (scope computed from the method); the controller's standard-templates master control.
  'ecom/templates:POST',
  'ecom/templates/[...path]:POST',
  'ecom/templates/[...path]:PUT',
  'ecom/templates/[...path]:DELETE',
  'ecom/templates/wa/library:POST',
  'ecom/templates/wa/library:DELETE',
  // Platform admin on the controller host only (controllerHostRefusal + isPlatformAdmin), like the other ecom/customers controls.
  'ecom/customers/[id]/messaging/[...path]:POST',
  'ecom/customers/[id]/messaging/[...path]:PUT',
  'ecom/customers/[id]/messaging/[...path]:DELETE',
  // Renders a template preview from the posted draft (templates:read via proxyAdminMessaging); writes nothing.
  'messaging-templates/preview:POST',
  // Builds the cards for shared records as the caller may see them (team_hub:read, each kind's own read scope); writes nothing.
  'team-hub/records/resolve:POST',
])

// requireInfrastructure(req, 'write') and supportGate(req, <write action>) -> requireController(... '<area>:write').
const SUPPORT_WRITE_ACTIONS = ['reply', 'manage', 'tenant_write']
const CONTROLLER_WRITE_GATE = new RegExp(`requireInfrastructure\\([^)]*'write'\\)|supportGate\\([^)]*'(?:${SUPPORT_WRITE_ACTIONS.join('|')})'\\)`)

/** Top-level chunks of a route file (a declaration or statement starting in column 0), by declared name. */
function topLevelChunks(src: string): Map<string, string> {
  const chunks = new Map<string, string>()
  const starts = [...src.matchAll(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?\s+(\w+)|(?:const|let)\s+(\w+))/gm)]
  starts.forEach((m, i) => {
    const text = src.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : undefined)
    chunks.set(m[1] || m[2], text)
  })
  return chunks
}

// Mutating exports: `export async function POST`, `export const POST = ...`, `export { handle as POST }`.
function mutatingHandlers(src: string, chunks: Map<string, string>): Map<string, string> {
  const out = new Map<string, string>()
  for (const method of MUTATING) {
    const fn = chunks.get(method)
    if (fn && new RegExp(`^export\\s+(?:async\\s+)?(?:function|const)\\s+${method}\\b`).test(fn)) {
      out.set(method, fn)
      continue
    }
    const alias = src.match(new RegExp(`export\\s*\\{[^}]*\\b(\\w+)\\s+as\\s+${method}\\b`))
    if (alias) out.set(method, chunks.get(alias[1]) ?? alias[1])
  }
  return out
}

// A handler's text plus every file-local chunk it references (transitively): the helper it calls, the scope
// list or map it reads. A gate in a sibling handler never counts.
function reachable(text: string, chunks: Map<string, string>, seen = new Set<string>()): string {
  let all = text
  // Names in comments (a `// GET …` line trailing the previous chunk) are not references.
  const code = text.replace(/\/\/.*$/gm, '')
  for (const [name, body] of chunks) {
    if (seen.has(name) || body === text || !new RegExp(`\\b${name}\\b`).test(code)) continue
    seen.add(name)
    all += '\n' + reachable(body, chunks, seen)
  }
  return all
}

function hasWriteGate(text: string): boolean {
  // Gates: hasScope(...), requireAdminScope(req, '...:write'), aiDenial(role, scopes, '...:write'),
  // proxyAdminDocs(req, path, '...:write') (document-service proxy; checks hasScope before forwarding),
  // proxyAdminMessaging(req, path, '...:write') (checks hasScope before forwarding),
  // or aiDenial on a resolveAiScope() result, which only yields AI_ACTION_SCOPES (all :write).
  if (/hasScope\([^)]*:write'\)|requireAdminScope\([^)]*:write'\)|aiDenial\([^)]*:write'\)|proxyAdminDocs\([^)]*:write'\)/.test(text)) return true
  // proxyAdminMessaging(req, path, scope) checks hasScope before forwarding; a route passes it a :write scope (alone) per handler.
  const scopeLits = text.match(/'[a-z_]+:(?:read|write)'/g) ?? []
  if (/proxyAdminMessaging\(/.test(text) && scopeLits.length > 0 && scopeLits.every(l => l.endsWith(":write'"))) return true
  // settings/providers: the file-local actor('settings:write', req) runs requireAdminScope with that scope.
  if (/\bactor\('[a-z_]+:write'/.test(text)) return true
  // Drive and support route helpers that authenticate and check the named scope (lib/drive/http,
  // lib/support/http), the stock-keys route's platformOwner (requireAdminScope with that scope), and Controls'
  // controlsOwner (the store owner holding that scope; pinned in admin-role-scope-audit).
  if (/(driveActor|adminChat|adminFor|platformOwner|controlsOwner)\([^)]*:write'/.test(text)) return true
  // Controller panel helpers: a write need maps to a controller :write scope (pinned in the CONTROLLER_WRITE_GATES test).
  if (CONTROLLER_WRITE_GATE.test(text)) return true
  // Outreach: outreachGuard(req, 'write') checks ecom_outreach:write plus platform admin (lib/outreach/guard).
  if (/outreachGuard\([^)]*'write'\)/.test(text)) return true
  // Country prices: countryPricesGate(req, 'write') checks ecom_billing:write plus platform admin (pinned below).
  if (/countryPricesGate\([^)]*'write'/.test(text)) return true
  // Merging customers and its undo: mergeGate(req) checks ecom_customers:write plus platform admin (pinned below).
  if (/const actor = await mergeGate\(request\)\n\s*if \(actor instanceof Response\) return actor\n/.test(text)) return true
  // Shared channel routes: channelGate(req, route, 'write' | 'orders') checks the channel's own :write scope
  // (lib/marketplace/channel-gate; pinned below).
  if (/channelGate\([^)]*'(?:write|orders)'\)/.test(text)) return true
  // hasScope over a const list/map whose scope literals are all :write (uploads/image EDIT_SCOPES.some(...),
  // editor-sessions WRITE_SCOPE[resourceType], channels WRITE_SCOPE[channel]).
  const lits = text.match(/'[a-z_]+:(?:read|write)'/g) ?? []
  if (/hasScope\(/.test(text) && lits.length > 0 && lits.every(l => l.endsWith(":write'"))) return true
  // The products of a sales channel: the channel's own scope, from the one list of channels (pinned below).
  if (/hasScope\([^)]*productChannel\(channel\)\.writeScope\)/.test(text)) return true
  if (/aiDenial\(/.test(text) && /resolveAiScope\(/.test(text)) return true
  if (/CRON_SECRET|verifyCronRequest|authenticateServiceAccount/.test(text)) return true
  return false
}

const MUTATING = ['POST', 'PATCH', 'PUT', 'DELETE'] as const

/** Every mutating handler is checked on its own: a :write gate in a sibling handler does not cover it. */
function mutatingRoutesWithoutWriteScope(): string[] {
  const files = glob.sync('{admin,controller}-service/src/app/api/\\(admin\\)/admin/**/route.ts', { cwd: process.cwd() })
  const offenders: string[] = []
  for (const f of files) {
    const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8')
    const route = f.replace(/^[a-z]+-service\/src\/app\/api\/\(admin\)\/admin\//, '').replace('/route.ts', '')
    if (ALLOWED_WITHOUT_WRITE_SCOPE.has(route)) continue
    const chunks = topLevelChunks(src)
    for (const [method, text] of mutatingHandlers(src, chunks)) {
      if (ALLOWED_HANDLERS_WITHOUT_WRITE_SCOPE.has(`${route}:${method}`)) continue
      if (hasWriteGate(reachable(text, chunks))) continue
      offenders.push(`${route}:${method}`)
    }
  }
  return offenders.sort()
}

// Admin-only handlers that live OUTSIDE /api/admin (the storefront-facing api tree) but are
// only ever called by the admin console. They authenticate as an admin, so a read-only member
// with a valid admin session could reach the write unless it also gates on a :write scope.
// Each glob is a mutating handler that must carry the same :write check the /api/admin tree uses.
const ADMIN_ONLY_OUTSIDE_ADMIN = [
  'storefront-service/src/app/api/(public)/brands/route.ts',
  'storefront-service/src/app/api/(public)/brands/[id]/route.ts',
  'storefront-service/src/app/api/(public)/categories/[id]/route.ts',
  'storefront-service/src/app/api/(public)/categories/reorder/route.ts',
  'storefront-service/src/app/api/(public)/upload/route.ts',
  'storefront-service/src/app/api/(public)/gallery/upload/route.ts',
  'storefront-service/src/app/api/(public)/generate-image/route.ts',
  'storefront-service/src/app/api/(public)/orders/[id]/refund/route.ts',
  'storefront-service/src/app/api/(public)/orders/[id]/cancel-review/route.ts',
  'storefront-service/src/app/api/(public)/orders/[id]/return-review/route.ts',
  'storefront-service/src/app/api/(public)/orders/[id]/route.ts',
  'storefront-service/src/app/api/(public)/razorpay/payment-link/route.ts',
  'storefront-service/src/app/api/(public)/products/[id]/route.ts',
]

// products/[id] DELETE is a hard 405 that mutates nothing, so it needs no scope; the file's
// PATCH is what carries products:write.
const MUTATING_WITHOUT_SCOPE_OK = new Set(['storefront-service/src/app/api/(public)/products/[id]/route.ts'])

function adminOnlyRoutesWithoutWriteScope(): string[] {
  const offenders: string[] = []
  for (const f of ADMIN_ONLY_OUTSIDE_ADMIN) {
    const abs = path.join(process.cwd(), f)
    if (!fs.existsSync(abs)) {
      offenders.push(`${f} (missing)`)
      continue
    }
    const src = fs.readFileSync(abs, 'utf8')
    if (!/export async function (POST|PATCH|PUT|DELETE)\b/.test(src)) continue
    if (/hasScope\([^)]*:write'\)|requireAdminScope\([^)]*:write'\)|aiDenial\([^)]*:write'\)/.test(src)) continue
    if (MUTATING_WITHOUT_SCOPE_OK.has(f)) continue
    offenders.push(f)
  }
  return offenders.sort()
}

// A Next server action's id is global to the app, so a page's scope gate never covers it: every exported
// action starts with requireActionScope('<area>:write'). logout only ends the caller's own session; saveLocaleAction
// only stores the caller's own language (customers call it too, and they hold no scopes).
const ACTION_FILE_GLOBS = ['admin-service/src/app/\\(admin\\)/admin/**/*.ts', 'infra/shared/store-core/src/**/*.ts']
const ACTION_NOT_GATED = new Set([
  'infra/shared/store-core/src/app-shell/admin/logout-action.ts',
  'infra/shared/store-core/src/lib/i18n/set-locale-action.ts',
  // Home's numbers again, read only: home:read, and each card checks its own scope.
  'admin-service/src/app/(admin)/admin/home/actions.ts',
])
// createProduct / updateProduct return a friendly error from productsWriteError() (products:write) instead of throwing.
const ACTION_OWN_GATE = /^\s*const denied = await productsWriteError\(\)\s*\n\s*if \(denied\) return \{ error: denied \}/m

function serverActionsWithoutScope(): { files: number; offenders: string[] } {
  const files = ACTION_FILE_GLOBS.flatMap(g => glob.sync(g, { cwd: process.cwd() })).filter(f => {
    const head = fs.readFileSync(path.join(process.cwd(), f), 'utf8').slice(0, 200)
    return /^'use server'/m.test(head)
  })
  const offenders: string[] = []
  for (const f of files) {
    if (ACTION_NOT_GATED.has(f)) continue
    const chunks = topLevelChunks(fs.readFileSync(path.join(process.cwd(), f), 'utf8'))
    for (const [name, text] of chunks) {
      if (!/^export\s+async\s+function\b/.test(text)) continue
      const body = text.slice(text.indexOf('{', text.indexOf(')')) + 1)
      if (/^\s*await requireActionScope\('[a-z_]+:write'\)/.test(body) || ACTION_OWN_GATE.test(body)) continue
      offenders.push(`${f}:${name}`)
    }
  }
  return { files: files.length, offenders: offenders.sort() }
}

describe('an admin action is never reachable with read-only access', () => {
  it('gates every mutating endpoint on a :write scope', () => {
    expect(mutatingRoutesWithoutWriteScope()).toEqual([])
  })

  it('maps the controller write helpers to controller :write scopes', () => {
    const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8')
    const infra = read('controller-service/src/lib/infrastructure/access.ts')
    expect(infra).toMatch(/requireController\(request, scopeFor\('infrastructure', need === 'write' \? 'POST' : 'GET'\)\)/)
    const roles = read('infra/shared/store-core/src/lib/controller-auth/roles.ts')
    expect(roles).toMatch(/export function scopeFor[\s\S]*isReadMethod\(method\) \? 'read' : 'write'/)
    const support = read('controller-service/src/lib/owner-support/access.ts')
    expect(support).toMatch(/requireController\(request, SUPPORT_SCOPES\[action\]\)/)
    const map = support.match(/SUPPORT_SCOPES[^{]*\{([^}]*)\}/)?.[1] ?? ''
    for (const a of SUPPORT_WRITE_ACTIONS) expect(map).toMatch(new RegExp(`${a}: 'support:write'`))
  })

  it("maps the country prices gate's write need to ecom_billing:write", () => {
    const gate = fs.readFileSync(path.join(process.cwd(), 'controller-service/src/lib/region/country-prices-access.ts'), 'utf8')
    expect(gate).toMatch(/need: 'read' \| 'write'/)
    expect(gate).toMatch(/isPlatformAdmin\(admin\.role\) \|\| !hasScope\(admin\.role, admin\.scopes, `ecom_billing:\$\{need\}`\)/)
  })

  it('maps the customer merge gate to ecom_customers:write', () => {
    const gate = fs.readFileSync(path.join(process.cwd(), 'controller-service/src/lib/customers/merge-access.ts'), 'utf8')
    expect(gate).toMatch(/mayMerge = \(.*\) => isPlatformAdmin\(admin\.role\) && hasScope\(admin\.role, admin\.scopes \?\? \[\], 'ecom_customers:write'\)/)
    expect(gate).toMatch(/if \(!mayMerge\(admin\)\) return NextResponse\.json\(.*\{ status: 403 \}\)/)
  })

  it('gates admin-only write handlers outside /api/admin on a :write scope', () => {
    expect(adminOnlyRoutesWithoutWriteScope()).toEqual([])
  })

  it("maps the shared channel gate's write needs to the channel's :write scopes", () => {
    const gate = fs.readFileSync(path.join(process.cwd(), 'infra/shared/store-core/src/lib/marketplace/channel-gate.ts'), 'utf8')
    expect(gate).toMatch(/const scope = channelScopes\(spec\.id\)\[need\]\n.*requireAdminScope\(request, scope\)/)
    const s = channelScopes('any_channel')
    expect([s.write, s.orders].filter(x => !x.endsWith(':write'))).toEqual([])
  })

  it('gates every UPI QR intent kind on a :write scope', () => {
    expect(Object.values(QR_INTENT_SCOPE).filter(s => !s.endsWith(':write'))).toEqual([])
  })

  it('only allows :write scopes for client-chosen AI field scopes', () => {
    expect(AI_ACTION_SCOPES.filter(s => !s.endsWith(':write'))).toEqual([])
  })

  it('gates every server action on a :write scope, before anything else', { timeout: 30_000 }, () => {
    const { files, offenders } = serverActionsWithoutScope()
    expect(files).toBeGreaterThanOrEqual(20)
    expect(offenders).toEqual([])
  })

  it('only gives the JSON draft endpoints :write scopes', () => {
    expect([SCENARIO_DRAFTS.writeScope, ADS_CAMPAIGN_DRAFTS.writeScope, MADS_CAMPAIGN_DRAFTS.writeScope].filter(s => !s.endsWith(':write'))).toEqual([])
  })

  it("only gives the sales channels' products :write scopes", () => {
    expect(PRODUCT_CHANNELS.map(c => productChannel(c).writeScope).filter(s => !s.endsWith(':write'))).toEqual([])
  })

  it('reads a meaningful number of routes (guards the glob)', () => {
    expect(glob.sync('{admin,controller}-service/src/app/api/\\(admin\\)/admin/**/route.ts', { cwd: process.cwd() }).length).toBeGreaterThanOrEqual(339)
  })
})
