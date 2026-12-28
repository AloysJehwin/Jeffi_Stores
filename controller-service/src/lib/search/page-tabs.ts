import type { AdminPageTab } from '@/lib/admin/search/types'

// URL-addressable tabs per controller page, keyed by the nav href. A tab is shown when its page is (the page's scope
// gates it). `id` is what the page reads from ?tab=; a page's default tab omits `href`.

const overview = (): AdminPageTab => ({ id: 'overview', label: 'Overview', href: '', keywords: ['summary'] })

/** Overview / list pages that share EcomTabs; the default tab links to the bare page. */
const overviewList = (listLabel: string): AdminPageTab[] => [overview(), { id: 'list', label: listLabel }]

export const CONTROLLER_PAGE_TABS: Record<string, AdminPageTab[]> = {
  '/tenants': [...overviewList('All stores'), { id: 'same', label: 'Same customer?', keywords: ['duplicates', 'twice', 'merge', 'same mail', 'same phone'] }],
  '/store-status': overviewList('All stores'),
  '/billing': overviewList('All billing'),
  '/instances': overviewList('All instances'),
  '/pricing': [
    { id: 'server', label: 'Server', href: '', keywords: ['compute', 'ec2', 'rds', 'plans', 'margin'] },
    { id: 'ai', label: 'AI', keywords: ['credits', 'models', 'tokens'] },
    { id: 'messaging', label: 'SMS & WhatsApp add-on', keywords: ['messaging', 'sms', 'whatsapp', 'addon'] },
    { id: 'message-pricing', label: 'Message prices', keywords: ['sms', 'whatsapp', 'email', 'rates'] },
    { id: 'countries', label: 'Countries', keywords: ['abroad', 'currency', 'exchange rate', 'usd', 'eur', 'gbp', 'international'] },
  ],
  '/providers': [
    { id: 'platform', label: 'Platform default', href: '' },
    { id: 'overrides', label: 'Store overrides', keywords: ['tenant', 'per store'] },
  ],
  '/providers/numbers': [
    { id: 'map', label: 'Where each number is used', href: '', keywords: ['sms', 'whatsapp', 'sender', 'caller id', 'roles', 'separation'] },
    { id: 'team', label: 'Team WhatsApp number', href: '/providers/numbers#team', keywords: ['hand-off', 'handoff', 'support', 'leads'] },
    { id: 'api', label: 'WhatsApp API and SMS service number', href: '/providers/numbers#api', keywords: ['api', 'bulk', 'v1', 'dedicated'] },
  ],
  '/workflows': [
    { id: 'workflows', label: 'Workflows', href: '', keywords: ['automation', 'n8n', 'flows', 'canvas', 'triggers', 'outreach'] },
    { id: 'executions', label: 'Executions', keywords: ['runs', 'calls', 'campaign', 'test', 'schedule', 'program', 'settings', 'calling window'] },
    { id: 'lists', label: 'Lists' },
    { id: 'shops', label: 'Shops', href: '/workflows/shops', keywords: ['open map', 'find shops', 'leads'] },
    { id: 'store-previews', label: 'Store previews', href: '/workflows/previews', keywords: ['preview link', 'demo store', 'store before sign-up'] },
    { id: 'skills', label: 'Agents', keywords: ['skills', 'ai caller', 'prompts'] },
    { id: 'contacts', label: 'Contacts', keywords: ['leads', 'prospects'] },
    { id: 'suppressions', label: 'Suppressions', keywords: ['dnd', 'opt out', 'blocked'] },
  ],
  '/support': [
    { id: 'inbox', label: 'Inbox', href: '', keywords: ['conversations', 'tickets', 'owners', 'leads', 'team whatsapp', 'whatsapp', 'email', 'help chat'] },
    { id: 'canned', label: 'Canned replies', keywords: ['templates', 'saved replies'] },
  ],
  '/infrastructure': [
    { id: 'clouds', label: 'Clouds', href: '', keywords: ['aws', 'azure', 'accounts'] },
    { id: 'nodes', label: 'Clusters & nodes', keywords: ['kubernetes', 'k8s', 'servers'] },
    { id: 'stores', label: 'Stores', keywords: ['placement', 'pods'] },
    { id: 'provisioning', label: 'Provisioning', keywords: ['builds', 'jobs', 'queue'] },
    { id: 'capacity', label: 'Capacity', keywords: ['usage', 'headroom'] },
  ],
  '/team': [
    { id: 'members', label: 'Members', href: '', keywords: ['people', 'invite', 'roles'] },
    { id: 'grants', label: 'Cloud access', keywords: ['grants', 'aws', 'approve'] },
    { id: 'roles', label: 'Roles', keywords: ['permissions', 'scopes'] },
    { id: 'connectors', label: 'Connectors', keywords: ['integrations'] },
  ],
}

/** The tabs of a store's detail page (/tenants/:id?tab=). A copy of TENANT_TABS (EcomUI.tsx); a test keeps them equal. */
export const TENANT_DETAIL_TABS: { key: string; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'provisioning', label: 'Provisioning' },
  { key: 'infrastructure', label: 'Infrastructure' },
  { key: 'commerce', label: 'Commerce' },
  { key: 'shipments', label: 'Shipments' },
  { key: 'access', label: 'Access' },
  { key: 'certificates', label: 'Certificates' },
  { key: 'kyc', label: 'KYC' },
  { key: 'messaging', label: 'Messaging' },
  { key: 'numbers', label: 'SMS & WhatsApp numbers' },
]

/** Tabs of the Settings page; every member has them. */
export const SETTINGS_TABS: { id: string; label: string; keywords?: string[] }[] = [
  { id: 'profile', label: 'Profile', keywords: ['name', 'email', 'role', 'permissions'] },
  { id: 'security', label: 'Security', keywords: ['passkey', 'authenticator', 'totp', '2fa', 'recovery codes', 'step-up', 'sign-in'] },
  { id: 'sessions', label: 'Sessions', keywords: ['devices', 'sign out', 'logout'] },
  { id: 'preferences', label: 'Preferences', keywords: ['theme', 'dark mode', 'sidebar', 'appearance', 'language'] },
]

/** The page each record type opens on: gates recents and names the type in them. */
export const CONTROLLER_ENTITY_PAGES: Record<string, { href: string; noun: string }> = {
  tenants: { href: '/tenants', noun: 'Store' },
  tenant_tabs: { href: '/tenants', noun: 'Store' },
  owners: { href: '/tenants', noun: 'Owner' },
  team: { href: '/team', noun: 'Team member' },
  support: { href: '/support', noun: 'Conversation' },
  provisioning: { href: '/infrastructure', noun: 'Provisioning job' },
}
