// Review sign-in: one configured moderator account with a fixed code, for platform app reviewers who can't receive
// our email codes or hold a passkey. Off unless both env vars are set and well formed; flagship admin host only.
// Its sessions are short, marked on the session row, and reach only the scopes, pages and APIs listed here.

import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'
import { isControllerHost, isTenantAdminHost } from '@/lib/tenancy/admin-host'

export const REVIEW_SESSION_TTL_S = 2 * 60 * 60
/** auth_sessions.approval_status of a review session (the column is unused for other admin sessions). */
export const REVIEW_SESSION_MARK = 'review'
/** Never an owner or an admin: a wrongly configured address must not skip their second factor. */
const REVIEW_ROLE = 'moderator'
export const REVIEW_HOME = '/social-posts'

/** The most a review session can hold, whatever the account was granted. No customer, order or money scope. */
export const REVIEW_SCOPES: readonly string[] = [
  'social:read',
  'social:write',
  'social:approve',
  'meta_ads:read',
  'meta_ads:write',
  'meta_ads_campaigns:write',
  'whatsapp:read',
  'whatsapp:write',
  'google_ads:read',
  'google_ads:write',
  'google_ads_campaigns:write',
  'merchant_sync:read',
  'merchant_sync:write',
  'products:read',
  'products:write',
  'drive:read',
  'drive:write',
  // Team hub: only Meetings and Email, through the reviewer's own Google link (the APIs hide staff chats and people).
  'team_hub:read',
  'team_hub:write',
]

export function adminReviewConfig(): { email: string; code: string } | null {
  // A store's own pods get the platform secret too; the sign-in is the flagship's only.
  if (process.env.SERVICE_TENANT_SLUG) return null
  const email = (process.env.ADMIN_REVIEW_LOGIN_EMAIL || '').trim().toLowerCase()
  const code = (process.env.ADMIN_REVIEW_LOGIN_CODE || '').trim()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && /^\d{6}$/.test(code) ? { email, code } : null
}

const isFlagship = (tenantId: string | null | undefined) => !tenantId || tenantId === FLAGSHIP_TENANT_ID
const isConfiguredEmail = (email: string | null | undefined) => {
  const config = adminReviewConfig()
  return !!config && (email || '').trim().toLowerCase() === config.email
}

export function isReviewAccount(a: { email?: string | null; role?: string | null; tenantId?: string | null }): boolean {
  return isConfiguredEmail(a.email) && a.role === REVIEW_ROLE && isFlagship(a.tenantId)
}

/** The configured address, typed on the flagship's own admin host (x-tenant-id is set by middleware only). */
export function isReviewAddress(headers: Headers, email: string): boolean {
  if (!isConfiguredEmail(email) || !isFlagship(headers.get('x-tenant-id'))) return false
  const host = headers.get('x-forwarded-host') || headers.get('host') || ''
  return !isTenantAdminHost(host) && !isControllerHost(host)
}

/** The fixed code when `account` may use the review sign-in on this request, else null. */
export function reviewCodeFor(headers: Headers, account: { email?: string | null; role?: string | null }): string | null {
  if (!isReviewAddress(headers, account.email || '') || !isReviewAccount(account)) return null
  return adminReviewConfig()!.code
}

/** Its own OTP key, so the fixed code never works on another login. The space keeps it from passing as an email. */
export const reviewOtpKey = (email: string) => `admin review:${email.trim().toLowerCase()}`

export const reviewScopes = (granted: string[]) => granted.filter(s => REVIEW_SCOPES.includes(s))

const REVIEW_PAGES = [
  '/admin/social-posts',
  '/admin/meta-ads',
  '/admin/google-ads',
  '/admin/merchant',
  '/admin/merchant-sync',
  '/admin/data-source',
  '/admin/drive',
  '/admin/products',
  '/admin/team-hub',
  '/admin/whatsapp',
  '/admin/plan-locked',
  '/admin/login',
]

/** `path` is the /admin/... form. Each page's own scope still applies. */
export const reviewPageAllowed = (path: string) => REVIEW_PAGES.some(p => path === p || path.startsWith(p + '/'))

// Everything not listed is refused, so a new route is closed to review sessions until added here. Left out on
// purpose: customer, order and payment data, mail and message logs, notifications, team and account settings,
// token and CLI sign-in, session refresh, the store's own app credentials, disconnecting a live integration.
const GET_ONLY: readonly RegExp[] = [
  /^\/api\/admin\/events$/,
  /^\/api\/admin\/channels\//,
  /^\/api\/admin\/data-source\//,
  /^\/api\/admin\/integrations(\/(meta-app|oauth-app\/[^/]+|(meta-ads|google|google-ads)\/callback))?$/,
  /^\/api\/admin\/social\/(callback|network\/callback)$/,
  /^\/api\/admin\/(products|categories|brands)(\/(?!.*supplier-details).*)?$/,
  /^\/api\/admin\/(suggest|setup-guide|ai\/price|saved-views)$/,
  /^\/api\/admin\/filters\//,
  /^\/api\/(categories|gallery)$/,
  /^\/api\/support\/attachments\/[^/]+$/,
  /^\/api\/admin\/drive(\/files\/[^/]+\/content)?$/,
]

// Any method but DELETE.
const USE: readonly RegExp[] = [
  /^\/api\/auth\/rt$/,
  /^\/api\/admin\/auth\//,
  /^\/api\/admin\/(check-session|logout|session\/heartbeat)$/,
  /^\/api\/admin\/(social-posts|meta-ads|google-ads)(\/(?!account$).*)?$/,
  // Not the routes that paste a token over the store's own connection.
  /^\/api\/admin\/social\/(?!accounts$|networks\/[^/]+\/manual$)/,
  /^\/api\/admin\/merchant\/(?!amazon(\/|$))/,
  /^\/api\/admin\/integrations\/((meta-ads|google|google-ads)\/connect|test|sync)$/,
  // A review session's sheet link is its own row (lib/auth/review-request.ts); its sync only checks the sheet.
  /^\/api\/admin\/data-source\/google\/(connect|create|sync|reconcile|disconnect)$/,
  // The inbox, without the panels that show a customer's orders, quotations, payments or staff notes.
  /^\/api\/admin\/whatsapp(?!\/send-document$)(?!\/chats\/[^/]+\/(context|statement|sell|customer|rewards|quotations|links|documents|stock-alerts|coupon|ai|ai-timer|reminder|notes)(\/|$))(\/|$)/,
  /^\/api\/admin\/(uploads\/image|media\/videos(\/upload-url)?)$/,
  /^\/api\/admin\/draft-locks(\/|$)/,
  // Drive and Google Docs: the session sees only what it made and links its own Google account, never the store's.
  /^\/api\/admin\/drive\/(files|folders)$/,
  /^\/api\/admin\/drive\/google(\/(connect|finish|disconnect|files|files\/[^/]+\/preview|docs|import|save|sync\/[^/]+))?$/,
  // Team hub meetings and email; the Google link is per member, so the reviewer links their own account.
  /^\/api\/admin\/team-hub\/(members|meetings(\/[^/]+)?|email|google\/(connect|callback|disconnect))$/,
]

// DELETE only removes content the review features create or manage (a post, a template, a tag).
const REMOVE: readonly RegExp[] = [
  /^\/api\/admin\/social-posts\/[^/]+(\/instagram)?$/,
  /^\/api\/admin\/social\/(product-tags|templates\/[^/]+)$/,
  /^\/api\/admin\/google-ads\/campaign-drafts\/[^/]+$/,
  // Unlinking the session's own account: these never reach the store's (Facebook and Instagram are not OAuth networks here).
  /^\/api\/admin\/social\/networks\/[^/]+$/,
  /^\/api\/admin\/google-ads\/connection$/,
  /^\/api\/admin\/drive\/google\/sync\/[^/]+$/,
  // Only the organiser may cancel (lib/team-hub/meetings.ts), so this is the reviewer's own meeting.
  /^\/api\/admin\/team-hub\/meetings\/[^/]+$/,
]

// Reads only: customer lists and conversions sent to Google, alert mail and auto-posting stay as the store set them, and
// the Merchant console's refreshes and fixes (they rewrite the store's reports, prices and GTINs).
const NO_WRITE: readonly RegExp[] = [
  /^\/api\/admin\/google-ads\/(audiences|alerts|digest|conversions)(\/|$)/,
  /^\/api\/admin\/social\/autopost(\/|$)/,
  /^\/api\/admin\/merchant\/(gmc-status\/refresh|console\/(refresh|actions))$/,
]

export function reviewApiAllowed(path: string, method: string): boolean {
  const verb = method.toUpperCase()
  const matches = (rules: readonly RegExp[]) => rules.some(r => r.test(path))
  if (verb === 'OPTIONS') return true
  const read = verb === 'GET' || verb === 'HEAD'
  if (!read && matches(NO_WRITE)) return false
  if (verb === 'DELETE') return matches(REMOVE)
  if (read && matches(GET_ONLY)) return true
  return matches(USE)
}
