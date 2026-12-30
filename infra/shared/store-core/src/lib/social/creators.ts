import { META_GRAPH } from '@/lib/catalog/meta'
import { getTenantSocialAccounts } from '@/lib/tenant-registry'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { query, queryOne } from '@/lib/shared/db'
import { authFor } from './accounts'

// Creators (branded content / partnership ads), read live from Meta; only the approved creators' ids are stored.
// Instagram: branded_content_tag_approval (approved creators), branded_content_ad_permissions (partnership-ad
// permissions). Facebook: partnership-ads/fb-account-level-permissions and fb-branded-content (Bearer token).
// Advertisable posts: the Partnership Ads advertisable-content API (the per-network endpoints were removed 2026-12-01).
// Docs: https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-creative/partnership-ads

export const IG_CREATOR_SCOPE = 'instagram_branded_content_brand'
export const IG_ADS_SCOPE = 'instagram_branded_content_ads_brand'
export const FB_ADS_SCOPE = 'facebook_branded_content_ads_brand'

const PARTNERSHIP_API = 'https://api.facebook.com/partnership-ads'
const FB_PERMISSION_STATUS: Record<number, string> = { 1: 'PENDING', 2: 'APPROVED', 3: 'REJECTED', 4: 'REVOKED', 5: 'SELF_REMOVED', 6: 'CANCELED', 7: 'APPROVED' }

export class CreatorsError extends Error {
  constructor(message: string, public status = 400) {
    super(message)
  }
}

export interface Creator {
  id: string
  username: string | null
}
export interface AdPermission {
  id: string
  creatorId: string | null
  creator: string | null
  status: string
}
export interface BrandedPost {
  id: string
  platform: 'instagram' | 'facebook'
  permalink: string | null
  caption: string | null
  creator: string | null
  createdAt: string | null
  adEligibility: string | null
  permissionStatus: string | null
}
export interface CreatorsSection<Extra = object> {
  connected: boolean
  /** Permissions the connection lacks; the section needs a reconnect when non-empty. */
  missingScopes: string[]
  error?: string
  posts: BrandedPost[]
  permissions: AdPermission[]
  postsError?: string
  permissionsError?: string
  extra?: Extra
}
export interface CreatorsOverview {
  instagram: CreatorsSection<{ creators: Creator[]; creatorsError?: string }>
  facebook: CreatorsSection
}

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Request failed')

async function graph(path: string, token: string, opts: { method?: 'GET' | 'POST' | 'DELETE'; params?: Record<string, string> } = {}): Promise<any> {
  const method = opts.method ?? 'GET'
  const qs = new URLSearchParams({ ...(opts.params ?? {}), access_token: token })
  const res = await fetch(method === 'POST' ? `${META_GRAPH}/${path}` : `${META_GRAPH}/${path}?${qs}`, {
    method,
    ...(method === 'POST' ? { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: qs } : {}),
  })
  const json: any = await res.json().catch(() => ({}))
  if (!res.ok || json?.error) throw new CreatorsError(`Meta: ${json?.error?.message ?? `HTTP ${res.status}`}`, res.ok ? 400 : res.status)
  return json
}

async function partnership(path: string, token: string, opts: { method?: 'GET' | 'POST'; query?: Record<string, string>; body?: unknown } = {}): Promise<any> {
  const qs = opts.query ? `?${new URLSearchParams(opts.query)}` : ''
  const res = await fetch(`${PARTNERSHIP_API}/${path}${qs}`, {
    method: opts.method ?? 'GET',
    headers: { Authorization: `Bearer ${token}`, 'X-API-Version': '1.0.0', ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  })
  const json: any = await res.json().catch(() => ({}))
  if (!res.ok || json?.error) throw new CreatorsError(`Meta: ${json?.error?.message ?? json?.message ?? `HTTP ${res.status}`}`, res.ok ? 400 : res.status)
  return json
}

const rowsOf = (j: any): any[] => (Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : [])
const cleanUsername = (u: string) => u.trim().replace(/^@/, '')

/** Permissions Meta granted to the store's connection; null when it was never recorded (don't block then). */
async function grantedScopes(tenantId: string | null): Promise<string[] | null> {
  const rows = await getTenantSocialAccounts(tenantId ?? PLATFORM_TENANT_ID).catch(() => [])
  const row = rows.find(r => r.provider === 'instagram') ?? rows.find(r => r.provider === 'facebook')
  return row?.granted_scopes ?? null
}

async function businessIdFor(pageId: string, token: string): Promise<string> {
  const j = await graph(pageId, token, { params: { fields: 'business' } })
  const id = j?.business?.id
  if (!id) throw new CreatorsError('This Page is not linked to a Meta Business portfolio, which partnership ads need.')
  return String(id)
}

const CONTENT_FIELDS =
  'content_id,platform,permalink,caption,creation_time,author{display_name,ig_user_id,fb_page_id},partnership_info{ad_eligibility,permission_status,permission_type}'

/** Posts where creators tagged the brand as a paid partner, from the advertisable-content API. */
async function advertisablePosts(network: 'instagram' | 'facebook', businessId: string, targetId: string, token: string): Promise<BrandedPost[]> {
  const j = await graph(`${businessId}/partnership-ads-advertisable-content`, token, {
    params: { [network === 'instagram' ? 'ig_user_id' : 'fb_page_id']: targetId, content_types: '["BRANDED_CONTENT"]', fields: CONTENT_FIELDS, limit: '50' },
  })
  return rowsOf(j).map(r => {
    const info = Array.isArray(r.partnership_info) ? r.partnership_info[0] : r.partnership_info
    return {
      id: String(r.content_id),
      platform: network,
      permalink: r.permalink ?? null,
      caption: r.caption ?? null,
      creator: r.author?.display_name ?? null,
      createdAt: r.creation_time ?? null,
      adEligibility: info?.ad_eligibility ?? null,
      permissionStatus: info?.permission_status ?? null,
    }
  })
}

// Meta only answers for given creator ids (user_ids is required), so the creators added here are remembered in the
// store's site_settings and their approval is read live.
export const IG_CREATORS_SETTING = 'ig_approved_creators'

async function rememberedCreators(): Promise<Creator[]> {
  const row = await queryOne<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = $1`, [IG_CREATORS_SETTING]).catch(() => null)
  try {
    const list = row?.value ? JSON.parse(row.value) : []
    return Array.isArray(list) ? list.filter(c => c?.id).map(c => ({ id: String(c.id), username: c.username ?? null })) : []
  } catch {
    return []
  }
}

async function rememberCreators(list: Creator[]): Promise<void> {
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [IG_CREATORS_SETTING, JSON.stringify(list.slice(0, 100))]
  )
}

async function igCreators(igUserId: string, token: string): Promise<Creator[]> {
  const known = await rememberedCreators()
  if (!known.length) return []
  const j = await graph(`${igUserId}/branded_content_tag_approval`, token, { params: { user_ids: JSON.stringify(known.map(c => c.id)), fields: 'id,username' } })
  const names = new Map(known.map(c => [c.id, c.username]))
  return rowsOf(j).map(r => ({ id: String(r.id), username: r.username ?? names.get(String(r.id)) ?? null }))
}

async function igPermissions(igUserId: string, token: string): Promise<AdPermission[]> {
  const j = await graph(`${igUserId}/branded_content_ad_permissions`, token, { params: { limit: '100' } })
  return rowsOf(j).map(r => ({ id: String(r.id), creatorId: r.creator_id ?? null, creator: r.creator_username ?? null, status: String(r.permission_status ?? 'UNKNOWN') }))
}

async function fbPermissions(pageId: string, token: string): Promise<AdPermission[]> {
  const j = await partnership(`fb-account-level-permissions/${pageId}`, token, { query: { limit: '100' } })
  return rowsOf(j).map(r => ({
    id: String(r.id),
    creatorId: r.partner_page_id != null ? String(r.partner_page_id) : null,
    creator: r.partner_page_id != null ? `Page ${r.partner_page_id}` : null,
    status: `${FB_PERMISSION_STATUS[Number(r.status)] ?? 'UNKNOWN'}${r.permission_direction ? ` (${r.permission_direction})` : ''}`,
  }))
}

/** Posts where creators tagged the Page as sponsor, from the Facebook branded-content API. */
async function fbBrandedPosts(pageId: string, token: string): Promise<BrandedPost[]> {
  const j = await partnership(`fb-branded-content/${pageId}/branded-content-posts`, token, { query: { limit: '50' } })
  return rowsOf(j).map(r => ({
    id: String(r.fb_post_id),
    platform: 'facebook' as const,
    permalink: `https://www.facebook.com/${r.fb_post_id}`,
    caption: null,
    creator: r.creator_page_name ?? null,
    createdAt: r.created_at ?? null,
    adEligibility: null,
    permissionStatus: null,
  }))
}

const settled = async <T>(p: Promise<T>, fallback: T): Promise<[T, string | undefined]> => {
  try {
    return [await p, undefined]
  } catch (e) {
    return [fallback, msg(e)]
  }
}

export async function loadCreators(tenantId: string | null): Promise<CreatorsOverview> {
  const [ig, fb, granted] = await Promise.all([authFor(tenantId, 'instagram'), authFor(tenantId, 'facebook'), grantedScopes(tenantId)])
  const missing = (...need: string[]) => (granted ? need.filter(s => !granted.includes(s)) : [])
  const empty = <E,>(connected: boolean, missingScopes: string[], extra?: E): CreatorsSection<E> => ({ connected, missingScopes, posts: [], permissions: [], extra })

  const instagram: CreatorsOverview['instagram'] = empty(!!ig, missing(IG_CREATOR_SCOPE, IG_ADS_SCOPE), { creators: [] as Creator[] })
  if (ig) {
    const miss = missing(IG_CREATOR_SCOPE, IG_ADS_SCOPE)
    const creatorsMissing = miss.includes(IG_CREATOR_SCOPE)
    const adsMissing = miss.includes(IG_ADS_SCOPE)
    const [creators, creatorsError]: [Creator[], string | undefined] = creatorsMissing ? [[], undefined] : await settled(igCreators(ig.targetId, ig.accessToken), [] as Creator[])
    instagram.extra = { creators, ...(creatorsError ? { creatorsError } : {}) }
    if (!adsMissing) {
      const [permissions, permissionsError] = await settled(igPermissions(ig.targetId, ig.accessToken), [] as AdPermission[])
      instagram.permissions = permissions
      if (permissionsError) instagram.permissionsError = permissionsError
      if (fb) {
        const [posts, postsError] = await settled(businessIdFor(fb.targetId, fb.accessToken).then(b => advertisablePosts('instagram', b, ig.targetId, ig.accessToken)), [] as BrandedPost[])
        instagram.posts = posts
        if (postsError) instagram.postsError = postsError
      } else instagram.postsError = 'Connect the Facebook Page linked to this Instagram account to list posts.'
    }
  }

  const facebook: CreatorsSection = empty(!!fb, missing(FB_ADS_SCOPE))
  if (fb && !facebook.missingScopes.length) {
    const [permissions, permissionsError] = await settled(fbPermissions(fb.targetId, fb.accessToken), [] as AdPermission[])
    facebook.permissions = permissions
    if (permissionsError) facebook.permissionsError = permissionsError
    const [posts, postsError] = await settled(
      fbBrandedPosts(fb.targetId, fb.accessToken).then(async branded => {
        const ads = await businessIdFor(fb.targetId, fb.accessToken)
          .then(b => advertisablePosts('facebook', b, fb.targetId, fb.accessToken))
          .catch(() => [] as BrandedPost[])
        const byId = new Map(ads.map(a => [a.id, a]))
        return [...branded.map(p => ({ ...p, ...(byId.get(p.id) ? { adEligibility: byId.get(p.id)!.adEligibility, permissionStatus: byId.get(p.id)!.permissionStatus } : {}) })), ...ads.filter(a => !branded.some(p => p.id === a.id))]
      }),
      [] as BrandedPost[]
    )
    facebook.posts = posts
    if (postsError) facebook.postsError = postsError
  }
  return { instagram, facebook }
}

export type CreatorAction =
  | { network: 'instagram'; action: 'approve'; username: string }
  | { network: 'instagram'; action: 'remove'; creatorId: string }
  | { network: 'instagram'; action: 'request_ad_permission'; username: string }
  | { network: 'instagram'; action: 'revoke_ad_permission'; creatorId: string }
  | { network: 'facebook'; action: 'request_ad_permission'; partnerPageId: string }
  | { network: 'facebook'; action: 'revoke_ad_permission'; partnerPageId: string }

async function requireAuth(tenantId: string | null, network: 'instagram' | 'facebook') {
  const auth = await authFor(tenantId, network)
  if (!auth) throw new CreatorsError(`Connect ${network === 'instagram' ? 'Instagram' : 'Facebook'} in Accounts first.`, 409)
  return { auth, granted: await grantedScopes(tenantId) }
}

function scopeGuard(granted: string[] | null, scope: string) {
  if (granted && !granted.includes(scope)) throw new CreatorsError(`Reconnect Facebook in Accounts to allow ${scope}.`, 409)
}

/** Resolves an Instagram username to its id; only business and creator accounts can be looked up. */
export async function resolveInstagramUser(igUserId: string, username: string, token: string): Promise<Creator> {
  const name = cleanUsername(username)
  if (!/^[A-Za-z0-9._]{1,30}$/.test(name)) throw new CreatorsError('Enter a valid Instagram username.')
  const j = await graph(igUserId, token, { params: { fields: `business_discovery.username(${name}){id,username}` } }).catch(() => {
    throw new CreatorsError(`@${name} was not found. Only Instagram business or creator accounts can be added.`, 404)
  })
  const bd = j?.business_discovery
  if (!bd?.id) throw new CreatorsError(`@${name} was not found. Only Instagram business or creator accounts can be added.`, 404)
  return { id: String(bd.id), username: bd.username ?? name }
}

export async function runCreatorAction(tenantId: string | null, a: CreatorAction): Promise<{ ok: true; message: string }> {
  if (a.network === 'instagram') {
    const { auth, granted } = await requireAuth(tenantId, 'instagram')
    const ig = auth.targetId
    const token = auth.accessToken
    if (a.action === 'approve' || a.action === 'remove') {
      scopeGuard(granted, IG_CREATOR_SCOPE)
      const creator = a.action === 'approve' ? await resolveInstagramUser(ig, a.username, token) : { id: String(a.creatorId), username: null }
      if (!creator.id) throw new CreatorsError('Creator is required.')
      const j = await graph(`${ig}/branded_content_tag_approval`, token, {
        method: a.action === 'approve' ? 'POST' : 'DELETE',
        params: { user_ids: JSON.stringify([creator.id]) },
      })
      if (j?.success === false || j === false) throw new CreatorsError('Meta did not accept the change. Check the account and try again.')
      const known = (await rememberedCreators()).filter(c => c.id !== creator.id)
      await rememberCreators(a.action === 'approve' ? [...known, { id: creator.id, username: creator.username }] : known).catch(() => {})
      return { ok: true, message: a.action === 'approve' ? `@${creator.username} can now tag your brand.` : 'Creator removed.' }
    }
    scopeGuard(granted, IG_ADS_SCOPE)
    if (a.action === 'request_ad_permission') {
      const name = cleanUsername(a.username)
      if (!name) throw new CreatorsError('Enter an Instagram username.')
      await graph(`${ig}/branded_content_ad_permissions`, token, { method: 'POST', params: { creator_instagram_username: name } })
      return { ok: true, message: `Permission request sent to @${name}. They approve it in Instagram.` }
    }
    if (!a.creatorId) throw new CreatorsError('Creator is required.')
    await graph(`${ig}/branded_content_ad_permissions`, token, { method: 'POST', params: { creator_instagram_account: String(a.creatorId), revoke: 'true' } })
    return { ok: true, message: 'Permission revoked.' }
  }
  const { auth, granted } = await requireAuth(tenantId, 'facebook')
  scopeGuard(granted, FB_ADS_SCOPE)
  const partner = Number(String(a.partnerPageId).trim())
  if (!Number.isSafeInteger(partner) || partner <= 0) throw new CreatorsError("Enter the creator's numeric Facebook Page ID.")
  const act = a.action === 'request_ad_permission' ? 'send-request' : 'revoke-permission'
  const out = await partnership(`fb-account-level-permissions/${auth.targetId}`, auth.accessToken, { method: 'POST', body: [{ partner_page_id: partner, action: act }] })
  const item = rowsOf(out)[0]
  if (item && item.status === 'failure') throw new CreatorsError(`Meta: ${item.error_message ?? 'The request failed.'}`)
  return { ok: true, message: a.action === 'request_ad_permission' ? 'Permission request sent. The Page admin approves it on Facebook.' : 'Permission revoked.' }
}
