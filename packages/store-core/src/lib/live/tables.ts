// Which table writes reach open pages (live refresh). Sessions, locks, views and other request bookkeeping are
// written while people merely browse: announcing them would refresh every open page for nothing.

const QUIET = new Set([
  '_debug_log',
  'admin_audit_log',
  'admin_session_auth',
  'ai_cache',
  'auth_session_keys',
  'auth_sessions',
  'controller_audit_log',
  'controller_sessions',
  'customer_activity_log',
  'draft_locks',
  'draft_presence',
  'drive_access_log',
  'ecom_events',
  'ecom_sessions',
  'editor_sessions',
  'failed_login_attempts',
  'gmc_issue_cache',
  'otp_verifications',
  'page_events',
  'product_views',
  'public_api_idempotency',
  'schema_migrations',
  'search_logs',
  'search_queries',
  'showcase_events',
  'showcase_preview_tokens',
  'showcase_sessions',
  'site_studio_sessions',
  'subscription_plans_cache',
  'team_dev_logins',
  'team_dev_tokens',
  'upload_sessions',
  'vault_access_log',
])

/** Never announced. */
export function quietTable(table: string): boolean {
  return QUIET.has(table) || table.startsWith('pg_')
}

// Written all day by shoppers and syncs: a page refreshes for them only when a route rule names them.
const CHATTY = /^(carts?|cart_items|wishlists?|wishlist_items|notifications|admin_notifications)$|_(metrics|metrics_daily|log|logs|events|state|queue|runs|cursors)$/

/** Left out of the default rule (a page no route rule covers). */
export function chattyTable(table: string): boolean {
  return CHATTY.test(table)
}

const MAYBE_WRITE = /insert|update|delete|truncate|merge/i
const WRITE =
  /\b(?:insert\s+into|update(?:\s+only)?|delete\s+from(?:\s+only)?|truncate(?:\s+table)?(?:\s+only)?|merge\s+into)\s+(?:"?public"?\.)?"?([a-z_]+)"?/gi
// What follows UPDATE in a row lock (SELECT … FOR UPDATE SKIP LOCKED) or an upsert (DO UPDATE SET).
const NOT_TABLES = new Set(['set', 'skip', 'of', 'nowait'])

// Job bookkeeping kept in site_settings; no page shows it.
const isJobRecord = (params?: unknown[]) => typeof params?.[0] === 'string' && params[0].startsWith('cron_')

/** Every table a statement writes (cache invalidation reads the same list: cache/write-hook.ts). */
export function writtenTables(sql: string, params?: unknown[]): string[] {
  if (!MAYBE_WRITE.test(sql)) return []
  const tables = new Set<string>()
  for (const match of sql.matchAll(WRITE)) {
    const table = match[1].toLowerCase()
    if (NOT_TABLES.has(table) || (table === 'site_settings' && isJobRecord(params))) continue
    tables.add(table)
  }
  return [...tables]
}

export const BEGINS = /^\s*(?:begin|start\s+transaction)\b/i
export const ENDS = /^\s*(?:commit|end|rollback(?!\s+to))\b/i
export const ROLLBACK = /^\s*rollback(?!\s+to)\b/i
