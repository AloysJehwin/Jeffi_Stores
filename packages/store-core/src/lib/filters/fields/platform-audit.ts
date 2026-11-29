import { defineFields, type FilterOption } from '@jeffi/list-filters/client'
import { LOG_COUNT_CAP, LOG_DEFAULT_DAYS } from './audit'

// The controller's platform audit trail (client-safe; the SQL is in ../entities/platform-audit.ts): the flagship's
// admin_audit_log plus platform events kept in other tables, one timeline. Last 7 days unless dates are picked.

export { LOG_COUNT_CAP as PLATFORM_AUDIT_COUNT_CAP, LOG_DEFAULT_DAYS as PLATFORM_AUDIT_DEFAULT_DAYS }

export const PLATFORM_AUDIT_KEY = 'platform.audit'

export const PLATFORM_AUDIT_SOURCES = {
  admin: 'Admin actions',
  security: 'Sign-in security',
  provisioning: 'Provisioning',
  wallet: 'Wallet ledger',
  kyc: 'KYC decisions',
  service: 'Service approvals',
} as const

export type PlatformAuditSource = keyof typeof PLATFORM_AUDIT_SOURCES

const SOURCE_OPTIONS: FilterOption[] = Object.entries(PLATFORM_AUDIT_SOURCES).map(([value, label]) => ({ value, label }))

const vh = (label: string, section: string) => ({ label, type: 'value-help', section, placeholder: `Any ${label.toLowerCase()}`, noun: 'Events' }) as const

export const PLATFORM_AUDIT_FIELDS = defineFields({
  source: { label: 'Source', type: 'multi-select', quick: true, section: 'Event', options: SOURCE_OPTIONS },
  created: { name: ['from', 'to'], label: 'Date', type: 'date-range', section: 'Event' },
  action: vh('Action', 'Event'),
  entity_type: vh('Record type', 'Event'),
  entity_id: { label: 'Record ID', type: 'text', placeholder: 'Starts with…', section: 'Event' },
  actor: vh('Actor', 'Who'),
  tenant: vh('Store', 'Who'),
})

export const PLATFORM_AUDIT_SEARCH = { placeholder: 'Search summaries and details…', param: 'search' }
