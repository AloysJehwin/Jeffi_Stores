// @vitest-environment node
//
// Scope matrix (jeffi_test tier): for every assignable tenant scope, an admin session holding ONLY that
// scope (role 'admin', never a bypassing role) hits one representative list route (200), a route of a
// different scope (403) and, where a :write exists, a mutating route with only the weaker scope (403).
// The cases are keyed by scope; COVERAGE below fails when a scope is added to the catalog without one.
// Routes are called directly (real authenticateAdmin -> session -> hasScope); the middleware gate is
// checked against the same map with getScopeForPath. An Owner-only scope (minRole) is held by an owner session.
// The role ceiling: a Manager holding every scope it may tick gets 403 on each Owner endpoint, Staff on each
// Manager endpoint.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import { ADMIN_SCOPES, TENANT_SCOPE_KEYS, getScopeForPath, hasScope, minRoleFor } from '@/lib/auth/scopes'

type Handler = (req: any, ctx?: any) => Promise<Response>
const ID = '00000000-0000-4000-a000-000000000999'
const load = (dir: string): Promise<Record<string, Handler>> => LOADERS[dir.replace(NAMED, '[$1]')]()

// scope, route dir, accepted statuses
const READS: Array<[string, string, number[]?]> = [
  ['dashboard:read', 'dashboard/analytics'],
  ['products:read', 'products/overview'],
  ['products:read', 'products/[id]/addons', [200, 404]],
  ['categories:read', 'categories/overview'],
  ['brands:read', 'brands/overview'],
  ['catalog_enrichment:read', 'catalog-enrichment/overview'],
  ['merchant_sync:read', 'merchant/status'],
  ['amazon:read', 'amazon/console'],
  ['myntra:read', 'myntra/settlements'],
  ['ajio:read', 'ajio/settlements'],
  ['flipkart:read', 'flipkart/settlements'],
  ['jiomart:read', 'marketplaces/[channel=jiomart]/settlements'],
  ['ebay:read', 'marketplaces/[channel=ebay]/settlements'],
  ['orders:read', 'orders/overview'],
  ['returns:read', 'returns/overview'],
  ['replacements:read', 'replacements/overview'],
  ['delhivery:read', 'delhivery/overview'],
  ['warehouses:read', 'warehouses'],
  ['packing:read', 'packing/warehouses'],
  ['quotations:read', 'quotations/overview'],
  ['enquiries:read', 'enquiries/sources'],
  ['invoices:read', 'invoices/overview'],
  ['customers:read', 'customers/overview'],
  ['crm:read', 'crm/overview'],
  ['tasks:read', 'tasks/overview'],
  ['packing_slips:read', 'packing-slips/overview'],
  ['labels:read', 'labels/overview'],
  ['quick_scan:read', 'scan/overview'],
  ['reviews:read', 'reviews/overview'],
  ['coupons:read', 'coupons/overview'],
  ['review_forms:read', 'review-forms/overview'],
  ['mailer:read', 'marketing/messaging/overview'],
  ['campaigns:read', 'campaigns/overview'],
  ['whatsapp:read', 'whatsapp/agents'],
  ['subscriptions:read', 'subscriptions/overview'],
  ['vault:read', 'products/[id]/files', [200, 404]],
  ['drive:read', 'drive'],
  ['traffic:read', 'traffic/insights'],
  ['google_ads:read', 'google-ads/connection'],
  ['amazon_ads:read', 'amazon-ads/connection'],
  ['myntra_ads:read', 'myntra-ads/console', [200, 400]],
  ['ajio_ads:read', 'ajio-ads/console', [200, 400]],
  ['flipkart_ads:read', 'flipkart-ads/console', [200, 400]],
  ['meta_ads:read', 'meta-ads/connection'],
  ['social:read', 'social/networks'],
  ['financial:read', 'financial/overview'],
  ['inventory:read', 'inventory/overview'],
  ['shelving:read', 'shelving/overview'],
  ['gst:read', 'gst/credentials'],
  ['agent:read', 'agent/overview'],
  ['business_customers:read', 'business/customers/overview'],
  ['business_rfqs:read', 'business/rfqs/overview'],
  ['inflation:read', 'inflation/overview'],
  ['settings:read', 'template-variables'],
  ['team:read', 'team/overview'],
  ['credentials:read', 'settings/providers'],
  ['controls:read', 'controls/attribute-values', [200, 400]],
  ['audit:read', 'audit/overview'],
  ['service_accounts:read', 'service-accounts'],
  ['team_hub:read', 'team-hub/members'],
]

// write scope, method, route dir, the weaker scope held to prove the 403
const WRITES: Array<[string, string, string, string]> = [
  ['products:write', 'POST', 'products/draft', 'products:read'],
  ['categories:write', 'POST', 'categories/suggest-icon', 'categories:read'],
  ['brands:write', 'POST', 'brands/[id]/publish', 'brands:read'],
  ['catalog_enrichment:write', 'POST', 'catalog-enrichment/bulk-approve', 'catalog_enrichment:read'],
  ['merchant_sync:write', 'POST', 'merchant/register', 'merchant_sync:read'],
  ['amazon:write', 'POST', 'amazon/console/refresh', 'amazon:read'],
  ['amazon_pricing:write', 'POST', 'amazon/console/price', 'amazon:write'],
  ['amazon_orders:write', 'POST', 'amazon/orders/import', 'amazon:write'],
  ['myntra:write', 'POST', 'myntra/settlements/import', 'myntra:read'],
  ['myntra_orders:write', 'POST', 'myntra/orders/action', 'myntra:write'],
  ['ajio:write', 'POST', 'ajio/settlements/import', 'ajio:read'],
  ['ajio_orders:write', 'POST', 'ajio/orders/action', 'ajio:write'],
  ['flipkart:write', 'POST', 'flipkart/settlements/import', 'flipkart:read'],
  ['flipkart_orders:write', 'POST', 'flipkart/orders/action', 'flipkart:write'],
  ['jiomart:write', 'POST', 'marketplaces/[channel=jiomart]/settlements/import', 'jiomart:read'],
  ['jiomart_orders:write', 'POST', 'marketplaces/[channel=jiomart]/orders/action', 'jiomart:write'],
  ['ebay:write', 'POST', 'marketplaces/[channel=ebay]/settlements/import', 'ebay:read'],
  ['ebay_orders:write', 'POST', 'marketplaces/[channel=ebay]/orders/action', 'ebay:write'],
  ['orders:write', 'POST', 'orders/[id]/cancel', 'orders:read'],
  ['returns:write', 'POST', 'returns/[id]/valuate', 'returns:read'],
  ['replacements:write', 'POST', 'returns/[id]/valuate', 'replacements:read'],
  ['delhivery:write', 'POST', 'delhivery/pickup-locations/create', 'delhivery:read'],
  ['warehouses:write', 'POST', 'warehouses', 'warehouses:read'],
  ['packing:write', 'POST', 'packing/boxes', 'packing:read'],
  ['quotations:write', 'POST', 'quotations/[id]/convert-to-invoice', 'quotations:read'],
  ['enquiries:write', 'PUT', 'enquiries/sources/[source]', 'enquiries:read'],
  ['invoices:write', 'POST', 'invoices/drafts', 'invoices:read'],
  ['customers:write', 'POST', 'customers/[id]/notes', 'customers:read'],
  ['crm:write', 'POST', 'customers/[id]/whatsapp', 'crm:read'],
  ['packing_slips:write', 'POST', 'packing-slips/bulk', 'packing_slips:read'],
  ['labels:write', 'POST', 'labels', 'labels:read'],
  ['quick_scan:write', 'POST', 'scan/resolve', 'quick_scan:read'],
  ['reviews:write', 'PATCH', 'reviews', 'reviews:read'],
  ['coupons:write', 'POST', 'coupons/[id]/publish', 'coupons:read'],
  ['review_forms:write', 'POST', 'review-forms/[id]/publish', 'review_forms:read'],
  ['mailer:write', 'POST', 'mailer/draft', 'mailer:read'],
  ['campaigns:write', 'POST', 'campaigns/scenarios/create', 'campaigns:read'],
  ['whatsapp:write', 'POST', 'whatsapp/chats/[sessionId]/notes', 'whatsapp:read'],
  ['subscriptions:write', 'POST', 'subscriptions/[id]', 'subscriptions:read'],
  ['vault:write', 'POST', 'products/[id]/files', 'vault:read'],
  ['drive:write', 'POST', 'drive/folders', 'drive:read'],
  ['google_ads:write', 'POST', 'google-ads/connection', 'google_ads:read'],
  ['google_ads_campaigns:write', 'POST', 'google-ads/manage/campaigns', 'google_ads:write'],
  ['amazon_ads:write', 'POST', 'amazon-ads/console/sync', 'amazon_ads:read'],
  ['myntra_ads:write', 'POST', 'myntra-ads/import', 'myntra_ads:read'],
  ['ajio_ads:write', 'POST', 'ajio-ads/import', 'ajio_ads:read'],
  ['flipkart_ads:write', 'POST', 'flipkart-ads/import', 'flipkart_ads:read'],
  ['meta_ads:write', 'POST', 'meta-ads/console/sync', 'meta_ads:read'],
  ['meta_ads_campaigns:write', 'POST', 'meta-ads/console/actions', 'meta_ads:write'],
  ['social:write', 'POST', 'social/sync', 'social:read'],
  ['social:approve', 'POST', 'social-posts/[id]/approve', 'social:write'],
  ['financial:write', 'POST', 'financial/payables', 'financial:read'],
  ['inventory:write', 'PATCH', 'inventory/cost', 'inventory:read'],
  ['shelving:write', 'POST', 'shelving/warehouses', 'shelving:read'],
  ['gst:write', 'POST', 'gst/credentials/test', 'gst:read'],
  ['agent:write', 'POST', 'agent/chat', 'agent:read'],
  ['business_customers:write', 'POST', 'business/customers/[id]/approve', 'business_customers:read'],
  ['business_rfqs:write', 'POST', 'business/rfqs/[id]/convert-to-quotation', 'business_rfqs:read'],
  ['inflation:write', 'POST', 'inflation/rollback', 'inflation:read'],
  ['settings:write', 'PATCH', 'settings', 'settings:read'],
  ['controls:write', 'POST', 'controls', 'controls:read'],
  ['audit:write', 'POST', 'audit', 'audit:read'],
  ['service_accounts:write', 'POST', 'service-accounts', 'service_accounts:read'],
  ['team:write', 'DELETE', 'users/[id]', 'team:read'],
  ['credentials:write', 'PUT', 'settings/providers', 'credentials:read'],
  ['templates:write', 'POST', 'messaging-templates', 'templates:read'],
  ['team_hub:write', 'POST', 'team-hub/channels', 'team_hub:read'],
  ['dashboard:write', 'PUT', 'analytics/dashboards/[id]/shares', 'dashboard:read'],
]

// Scopes with no representative route here, and why.
const SKIPPED: Record<string, string> = {
  'notifications:read': 'hasScope grants it to every authenticated admin',
  'home:read': 'hasScope grants it to every authenticated admin; Home reads through each card\'s own scope',
  'setup_guide:read': 'hasScope grants it to every authenticated admin',
  'setup_guide:write': 'hasScope grants it to the store owner role only; the routes use the setup-guide gate',
  'templates:read': 'messaging-templates proxies to messaging-service, which is not running here',
  'tasks:write': 'no route checks it: the Tasks page edits tasks through customers/[id]/tasks, gated on customers:write',
  'merchant_sync:settings_write': 'merchant/console/actions chooses write vs settings_write from the action in the body',
  'page_defaults:write': 'analytics/layouts checks it only when the body or query asks for the store-wide default (route tests cover it)',
}

// Endpoints of the top role: refused to the role below whatever it holds.
const OWNER_ROUTES: Array<[string, string]> = [
  ['POST', 'users'],
  ['PATCH', 'users/[id]'],
  ['DELETE', 'users/[id]'],
  ['GET', 'team/overview'],
  ['GET', 'team/insights'],
  ['GET', 'settings/providers'],
  ['GET', 'settings/ai-enrichment'],
  ['GET', 'service-accounts'],
  ['POST', 'service-accounts'],
  ['PUT', 'integrations/phonepe'],
  ['PUT', 'integrations/upi/vpa'],
  ['POST', 'integrations/meta-app'],
  ['POST', 'whatsapp/connect'],
  ['GET', 'controls/attribute-values'],
  ['POST', 'controls'],
]
const MANAGER_ROUTES: Array<[string, string]> = [
  ['PATCH', 'settings'],
  ['GET', 'site-builder'],
  ['GET', 'sign-in-methods'],
  ['GET', 'inflation/overview'],
  ['POST', 'inflation/rollback'],
  ['GET', 'audit/overview'],
]

const LOADERS: Record<string, () => Promise<Record<string, Handler>>> = {
  'amazon/console': () => import('@admin/app/api/(admin)/admin/amazon/console/route') as any,
  'sign-in-methods': () => import('@admin/app/api/(admin)/admin/sign-in-methods/route') as any,
  'template-variables': () => import('@admin/app/api/(admin)/admin/template-variables/route') as any,
  'team/overview': () => import('@admin/app/api/(admin)/admin/team/overview/route') as any,
  'team/insights': () => import('@admin/app/api/(admin)/admin/team/insights/route') as any,
  'users': () => import('@admin/app/api/(admin)/admin/users/route') as any,
  'users/[id]': () => import('@admin/app/api/(admin)/admin/users/[id]/route') as any,
  'settings/providers': () => import('@admin/app/api/(admin)/admin/settings/providers/route') as any,
  'settings/ai-enrichment': () => import('@admin/app/api/(admin)/admin/settings/ai-enrichment/route') as any,
  'integrations/phonepe': () => import('@admin/app/api/(admin)/admin/integrations/phonepe/route') as any,
  'integrations/upi/vpa': () => import('@admin/app/api/(admin)/admin/integrations/upi/vpa/route') as any,
  'integrations/meta-app': () => import('@admin/app/api/(admin)/admin/integrations/meta-app/route') as any,
  'whatsapp/connect': () => import('@admin/app/api/(admin)/admin/whatsapp/connect/route') as any,
  'site-builder': () => import('@admin/app/api/(admin)/admin/site-builder/route') as any,
  'agent/chat': () => import('@admin/app/api/(admin)/admin/agent/chat/route') as any,
  'agent/overview': () => import('@admin/app/api/(admin)/admin/agent/overview/route') as any,
  'ajio-ads/console': () => import('@admin/app/api/(admin)/admin/ajio-ads/console/route') as any,
  'ajio-ads/import': () => import('@admin/app/api/(admin)/admin/ajio-ads/import/route') as any,
  'ajio/orders/action': () => import('@admin/app/api/(admin)/admin/ajio/orders/action/route') as any,
  'ajio/settlements': () => import('@admin/app/api/(admin)/admin/ajio/settlements/route') as any,
  'ajio/settlements/import': () => import('@admin/app/api/(admin)/admin/ajio/settlements/import/route') as any,
  'amazon-ads/connection': () => import('@admin/app/api/(admin)/admin/amazon-ads/connection/route') as any,
  'amazon-ads/console/sync': () => import('@admin/app/api/(admin)/admin/amazon-ads/console/sync/route') as any,
  'amazon/console/price': () => import('@admin/app/api/(admin)/admin/amazon/console/price/route') as any,
  'amazon/console/refresh': () => import('@admin/app/api/(admin)/admin/amazon/console/refresh/route') as any,
  'amazon/orders/import': () => import('@admin/app/api/(admin)/admin/amazon/orders/import/route') as any,
  'analytics/dashboards/[id]/shares': () => import('@admin/app/api/(admin)/admin/analytics/dashboards/[id]/shares/route') as any,
  'audit': () => import('@admin/app/api/(admin)/admin/audit/route') as any,
  'audit/overview': () => import('@admin/app/api/(admin)/admin/audit/overview/route') as any,
  'brands/[id]/publish': () => import('@admin/app/api/(admin)/admin/brands/[id]/publish/route') as any,
  'brands/overview': () => import('@admin/app/api/(admin)/admin/brands/overview/route') as any,
  'business/customers/[id]/approve': () => import('@admin/app/api/(admin)/admin/business/customers/[id]/approve/route') as any,
  'business/customers/overview': () => import('@admin/app/api/(admin)/admin/business/customers/overview/route') as any,
  'business/rfqs/[id]/convert-to-quotation': () => import('@admin/app/api/(admin)/admin/business/rfqs/[id]/convert-to-quotation/route') as any,
  'business/rfqs/overview': () => import('@admin/app/api/(admin)/admin/business/rfqs/overview/route') as any,
  'campaigns/overview': () => import('@admin/app/api/(admin)/admin/campaigns/overview/route') as any,
  'campaigns/scenarios/create': () => import('@admin/app/api/(admin)/admin/campaigns/scenarios/create/route') as any,
  'catalog-enrichment/bulk-approve': () => import('@admin/app/api/(admin)/admin/catalog-enrichment/bulk-approve/route') as any,
  'catalog-enrichment/overview': () => import('@admin/app/api/(admin)/admin/catalog-enrichment/overview/route') as any,
  'categories/overview': () => import('@admin/app/api/(admin)/admin/categories/overview/route') as any,
  'categories/suggest-icon': () => import('@admin/app/api/(admin)/admin/categories/suggest-icon/route') as any,
  'controls': () => import('@admin/app/api/(admin)/admin/controls/route') as any,
  'controls/attribute-values': () => import('@admin/app/api/(admin)/admin/controls/attribute-values/route') as any,
  'coupons/[id]/publish': () => import('@admin/app/api/(admin)/admin/coupons/[id]/publish/route') as any,
  'coupons/overview': () => import('@admin/app/api/(admin)/admin/coupons/overview/route') as any,
  'crm/overview': () => import('@admin/app/api/(admin)/admin/crm/overview/route') as any,
  'customers/[id]/notes': () => import('@admin/app/api/(admin)/admin/customers/[id]/notes/route') as any,
  'customers/[id]/whatsapp': () => import('@admin/app/api/(admin)/admin/customers/[id]/whatsapp/route') as any,
  'whatsapp/agents': () => import('@admin/app/api/(admin)/admin/whatsapp/agents/route') as any,
  'whatsapp/chats/[sessionId]/notes': () => import('@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/notes/route') as any,
  'customers/overview': () => import('@admin/app/api/(admin)/admin/customers/overview/route') as any,
  'dashboard/analytics': () => import('@admin/app/api/(admin)/admin/dashboard/analytics/route') as any,
  'delhivery/overview': () => import('@admin/app/api/(admin)/admin/delhivery/overview/route') as any,
  'warehouses': () => import('@admin/app/api/(admin)/admin/warehouses/route') as any,
  'packing/warehouses': () => import('@admin/app/api/(admin)/admin/packing/warehouses/route') as any,
  'packing/boxes': () => import('@admin/app/api/(admin)/admin/packing/boxes/route') as any,
  'team-hub/members': () => import('@admin/app/api/(admin)/admin/team-hub/members/route') as any,
  'team-hub/channels': () => import('@admin/app/api/(admin)/admin/team-hub/channels/route') as any,
  'delhivery/pickup-locations/create': () => import('@admin/app/api/(admin)/admin/delhivery/pickup-locations/create/route') as any,
  'drive': () => import('@admin/app/api/(admin)/admin/drive/route') as any,
  'drive/folders': () => import('@admin/app/api/(admin)/admin/drive/folders/route') as any,
  'enquiries/sources': () => import('@admin/app/api/(admin)/admin/enquiries/sources/route') as any,
  'enquiries/sources/[source]': () => import('@admin/app/api/(admin)/admin/enquiries/sources/[source]/route') as any,
  'financial/overview': () => import('@admin/app/api/(admin)/admin/financial/overview/route') as any,
  'financial/payables': () => import('@admin/app/api/(admin)/admin/financial/payables/route') as any,
  'flipkart-ads/console': () => import('@admin/app/api/(admin)/admin/flipkart-ads/console/route') as any,
  'flipkart-ads/import': () => import('@admin/app/api/(admin)/admin/flipkart-ads/import/route') as any,
  'flipkart/orders/action': () => import('@admin/app/api/(admin)/admin/flipkart/orders/action/route') as any,
  'flipkart/settlements': () => import('@admin/app/api/(admin)/admin/flipkart/settlements/route') as any,
  'flipkart/settlements/import': () => import('@admin/app/api/(admin)/admin/flipkart/settlements/import/route') as any,
  'google-ads/connection': () => import('@admin/app/api/(admin)/admin/google-ads/connection/route') as any,
  'google-ads/manage/campaigns': () => import('@admin/app/api/(admin)/admin/google-ads/manage/campaigns/route') as any,
  'gst/credentials': () => import('@admin/app/api/(admin)/admin/gst/credentials/route') as any,
  'gst/credentials/test': () => import('@admin/app/api/(admin)/admin/gst/credentials/test/route') as any,
  'inflation/overview': () => import('@admin/app/api/(admin)/admin/inflation/overview/route') as any,
  'inflation/rollback': () => import('@admin/app/api/(admin)/admin/inflation/rollback/route') as any,
  'inventory/cost': () => import('@admin/app/api/(admin)/admin/inventory/cost/route') as any,
  'inventory/overview': () => import('@admin/app/api/(admin)/admin/inventory/overview/route') as any,
  'invoices/drafts': () => import('@admin/app/api/(admin)/admin/invoices/drafts/route') as any,
  'invoices/overview': () => import('@admin/app/api/(admin)/admin/invoices/overview/route') as any,
  'labels': () => import('@admin/app/api/(admin)/admin/labels/route') as any,
  'labels/overview': () => import('@admin/app/api/(admin)/admin/labels/overview/route') as any,
  'mailer/draft': () => import('@admin/app/api/(admin)/admin/mailer/draft/route') as any,
  'marketing/messaging/overview': () => import('@admin/app/api/(admin)/admin/marketing/messaging/overview/route') as any,
  'marketplaces/[channel]/orders/action': () => import('@admin/app/api/(admin)/admin/marketplaces/[channel]/orders/action/route') as any,
  'marketplaces/[channel]/settlements': () => import('@admin/app/api/(admin)/admin/marketplaces/[channel]/settlements/route') as any,
  'marketplaces/[channel]/settlements/import': () => import('@admin/app/api/(admin)/admin/marketplaces/[channel]/settlements/import/route') as any,
  'merchant/register': () => import('@admin/app/api/(admin)/admin/merchant/register/route') as any,
  'merchant/status': () => import('@admin/app/api/(admin)/admin/merchant/status/route') as any,
  'messaging-templates': () => import('@admin/app/api/(admin)/admin/messaging-templates/route') as any,
  'meta-ads/connection': () => import('@admin/app/api/(admin)/admin/meta-ads/connection/route') as any,
  'meta-ads/console/actions': () => import('@admin/app/api/(admin)/admin/meta-ads/console/actions/route') as any,
  'meta-ads/console/sync': () => import('@admin/app/api/(admin)/admin/meta-ads/console/sync/route') as any,
  'myntra-ads/console': () => import('@admin/app/api/(admin)/admin/myntra-ads/console/route') as any,
  'myntra-ads/import': () => import('@admin/app/api/(admin)/admin/myntra-ads/import/route') as any,
  'myntra/orders/action': () => import('@admin/app/api/(admin)/admin/myntra/orders/action/route') as any,
  'myntra/settlements': () => import('@admin/app/api/(admin)/admin/myntra/settlements/route') as any,
  'myntra/settlements/import': () => import('@admin/app/api/(admin)/admin/myntra/settlements/import/route') as any,
  'orders/[id]/cancel': () => import('@admin/app/api/(admin)/admin/orders/[id]/cancel/route') as any,
  'orders/overview': () => import('@admin/app/api/(admin)/admin/orders/overview/route') as any,
  'packing-slips/bulk': () => import('@admin/app/api/(admin)/admin/packing-slips/bulk/route') as any,
  'packing-slips/overview': () => import('@admin/app/api/(admin)/admin/packing-slips/overview/route') as any,
  'products/[id]/files': () => import('@admin/app/api/(admin)/admin/products/[id]/files/route') as any,
  'products/[id]/addons': () => import('@admin/app/api/(admin)/admin/products/[id]/addons/route') as any,
  'products/draft': () => import('@admin/app/api/(admin)/admin/products/draft/route') as any,
  'products/overview': () => import('@admin/app/api/(admin)/admin/products/overview/route') as any,
  'quotations/[id]/convert-to-invoice': () => import('@admin/app/api/(admin)/admin/quotations/[id]/convert-to-invoice/route') as any,
  'quotations/overview': () => import('@admin/app/api/(admin)/admin/quotations/overview/route') as any,
  'replacements/overview': () => import('@admin/app/api/(admin)/admin/replacements/overview/route') as any,
  'returns/[id]/valuate': () => import('@admin/app/api/(admin)/admin/returns/[id]/valuate/route') as any,
  'returns/overview': () => import('@admin/app/api/(admin)/admin/returns/overview/route') as any,
  'review-forms/[id]/publish': () => import('@admin/app/api/(admin)/admin/review-forms/[id]/publish/route') as any,
  'review-forms/overview': () => import('@admin/app/api/(admin)/admin/review-forms/overview/route') as any,
  'reviews': () => import('@admin/app/api/(admin)/admin/reviews/route') as any,
  'reviews/overview': () => import('@admin/app/api/(admin)/admin/reviews/overview/route') as any,
  'scan/overview': () => import('@admin/app/api/(admin)/admin/scan/overview/route') as any,
  'scan/resolve': () => import('@admin/app/api/(admin)/admin/scan/resolve/route') as any,
  'service-accounts': () => import('@admin/app/api/(admin)/admin/service-accounts/route') as any,
  'settings': () => import('@admin/app/api/(admin)/admin/settings/route') as any,
  'shelving/overview': () => import('@admin/app/api/(admin)/admin/shelving/overview/route') as any,
  'shelving/warehouses': () => import('@admin/app/api/(admin)/admin/shelving/warehouses/route') as any,
  'social-posts/[id]/approve': () => import('@admin/app/api/(admin)/admin/social-posts/[id]/approve/route') as any,
  'social/networks': () => import('@admin/app/api/(admin)/admin/social/networks/route') as any,
  'social/sync': () => import('@admin/app/api/(admin)/admin/social/sync/route') as any,
  'subscriptions/[id]': () => import('@admin/app/api/(admin)/admin/subscriptions/[id]/route') as any,
  'subscriptions/overview': () => import('@admin/app/api/(admin)/admin/subscriptions/overview/route') as any,
  'tasks/overview': () => import('@admin/app/api/(admin)/admin/tasks/overview/route') as any,
  'traffic/insights': () => import('@admin/app/api/(admin)/admin/traffic/insights/route') as any,
}

// `[channel=jiomart]`: the shared route `[channel]`, asked for that channel. Every other parameter is ID.
const NAMED = /\[(\w+)=(\w+)\]/g
const urlOf = (dir: string) => `http://localhost/api/admin/${dir.replace(NAMED, '$2').replace(/\[[^\]]+\]/g, ID)}`
const paramsOf = (dir: string) => new Proxy(Object.fromEntries([...dir.matchAll(NAMED)].map(m => [m[1], m[2]])), { get: (named, k) => named[k as string] ?? ID })
// The role that may hold the scope: an Owner-only scope is held by an owner session (which holds every scope).
const roleFor = (scope: string) => (minRoleFor(scope) === 'super_admin' ? 'super_admin' : 'admin')
const readScopes = READS.map(r => r[0])
const covered = new Set([...READS.map(r => r[0]), ...WRITES.map(w => w[0]), ...Object.keys(SKIPPED)])
// Scopes whose page also needs another scope at the middleware gate (documented, not a gap in the handler).
// crm:write: the WhatsApp tab sits on the customer page, which needs customers:read anyway.
const MIDDLEWARE_NEEDS_PARENT = new Set(['vault:read', 'vault:write', 'crm:write'])

describe('scope matrix: catalog coverage and middleware map', () => {
  it('every assignable scope has a case or a stated reason to skip', () => {
    expect(TENANT_SCOPE_KEYS.filter(k => !covered.has(k))).toEqual([])
  })
  it('every case names a real, non-platform scope', () => {
    expect([...covered].filter(k => !TENANT_SCOPE_KEYS.includes(k))).toEqual([])
  })
  it('the middleware gate lets a holder of the page scope through to the handler', () => {
    const blocked: string[] = []
    for (const [scope, dir] of READS) {
      if (MIDDLEWARE_NEEDS_PARENT.has(scope)) continue
      const need = getScopeForPath(urlOf(dir).replace('http://localhost', ''))
      if (need && !hasScope(roleFor(scope), [scope], need)) blocked.push(`${scope} -> ${dir} needs ${need}`)
    }
    for (const [scope, , dir, weak] of WRITES) {
      if (MIDDLEWARE_NEEDS_PARENT.has(scope)) continue
      const need = getScopeForPath(urlOf(dir).replace('http://localhost', ''))
      if (need && !hasScope(roleFor(scope), [scope, weak], need)) blocked.push(`${scope} -> ${dir} needs ${need}`)
    }
    expect(blocked).toEqual([])
  })
  it('the middleware refuses an Owner page or API to a Manager, and a Manager one to Staff', () => {
    const below = (role: string) => TENANT_SCOPE_KEYS.filter(s => hasScope(role, TENANT_SCOPE_KEYS, s))
    for (const path of ['/admin/team', '/admin/service-accounts', '/admin/controls', '/api/admin/users', '/api/admin/team/overview', '/api/admin/settings/providers', '/api/admin/controls']) {
      expect(hasScope('admin', below('admin'), getScopeForPath(path)!), path).toBe(false)
    }
    for (const path of ['/admin/settings/site-builder', '/admin/settings/site-controls', '/admin/settings/shipping', '/admin/settings/taxes', '/admin/inflation', '/admin/audit']) {
      expect(hasScope('moderator', below('moderator'), getScopeForPath(path)!), path).toBe(false)
      expect(hasScope('admin', below('admin'), getScopeForPath(path)!), path).toBe(true)
    }
  })
})

describe.skipIf(!API_DB_ENABLED)('admin scope matrix (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let auth: typeof import('@/lib/auth/auth-sessions')
  const sids = new Map<string, string>()

  async function sidFor(scopes: string[], role: string): Promise<string> {
    const key = `${role}:${scopes.join(',')}`
    let sid = sids.get(key)
    if (!sid) {
      ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, scopes, role))
      sids.set(key, sid)
    }
    return sid
  }
  async function call(method: string, dir: string, scope: string | string[] | null, role = 'admin'): Promise<number> {
    const handler = (await load(dir))[method]
    const sid = scope ? await sidFor(Array.isArray(scope) ? scope : [scope], role) : undefined
    const body = method === 'GET' ? undefined : {}
    try {
      const res = await handler(await apiRequest(method, urlOf(dir), { sid, body }), { params: Promise.resolve(paramsOf(dir)) })
      return res.status
    } catch {
      return 599 // past the scope check: a proxy to a service that is not running here
    }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    auth = await import('@/lib/auth/auth-sessions')
  })
  afterAll(async () => {
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type='admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  describe.each(READS)('%s list route', (scope, dir, ok = [200]) => {
    it('200 with only this scope', async () => {
      expect(ok).toContain(await call('GET', dir, scope, roleFor(scope)))
    })
    it('401 without a session', async () => {
      expect(await call('GET', dir, null)).toBe(401)
    })
    it('403 for a session holding a different scope', async () => {
      const other = readScopes.find(o => o !== scope && !hasScope('admin', [o], scope))!
      expect(await call('GET', dir, other)).toBe(403)
    })
    it('write scope of the same feature also reads it', async () => {
      const w = scope.replace(':read', ':write')
      if (!TENANT_SCOPE_KEYS.includes(w)) return
      expect(ok).toContain(await call('GET', dir, w, roleFor(w)))
    })
  })

  describe.each(WRITES)('%s mutating route', (scope, method, dir, weak) => {
    it(`403 for ${weak} alone`, async () => {
      expect(await call(method, dir, weak)).toBe(403)
    })
    it('403 for a session holding a different scope', async () => {
      const other = readScopes.find(o => o !== scope && o !== weak && !hasScope('admin', [o], scope))!
      expect(await call(method, dir, other)).toBe(403)
    })
    it('is not refused for the write scope itself', async () => {
      // Empty body: handlers answer 400/404 (or proxy errors), never 401/403. Only routes that fail
      // before doing any work are probed, so nothing is written or sent.
      if (NO_PROBE.has(`${method} ${dir}`)) return
      const status = await call(method, dir, scope, roleFor(scope))
      expect([401, 403]).not.toContain(status)
    })
  })

  describe.each(OWNER_ROUTES)('Owner endpoint %s %s', (method, dir) => {
    it('403 for a Manager holding every scope', async () => {
      expect(await call(method, dir, TENANT_SCOPE_KEYS, 'admin')).toBe(403)
    })
    it('not refused to the Owner', async () => {
      if (method !== 'GET' || dir === 'settings/ai-enrichment') return // writes act; enrichment needs a tenant
      expect([401, 403]).not.toContain(await call(method, dir, TENANT_SCOPE_KEYS, 'super_admin'))
    })
  })

  describe.each(MANAGER_ROUTES)('Manager endpoint %s %s', (method, dir) => {
    it('403 for Staff holding every scope', async () => {
      expect(await call(method, dir, TENANT_SCOPE_KEYS, 'moderator')).toBe(403)
    })
    it('not refused to a Manager', async () => {
      if (method !== 'GET') return
      expect([401, 403]).not.toContain(await call(method, dir, TENANT_SCOPE_KEYS, 'admin'))
    })
  })
})

// Mutating routes that would act on an empty body or reach an external service: only the 403s are asserted.
const NO_PROBE = new Set<string>([
  'POST categories/suggest-icon', // AI route: also needs the AI admin scope
  'POST social-posts/[id]/approve', // needs social:write as well
  'POST catalog-enrichment/bulk-approve',
  'POST merchant/register',
  'POST amazon/console/refresh',
  'POST amazon-ads/console/sync',
  'POST meta-ads/console/sync',
  'POST social/sync',
  'POST inflation/rollback',
  'POST controls',
  'POST audit',
  'POST service-accounts',
  'POST gst/credentials/test',
  'POST agent/chat',
  'POST google-ads/connection',
  'POST labels',
  'POST packing-slips/bulk',
  'POST mailer/draft',
  'POST financial/payables',
  'PATCH settings',
  'POST messaging-templates',
  'DELETE users/[id]', // step-up first, then a hard delete
  'PUT settings/providers', // writes are refused off the controller host
])
