import type { Translate } from '@controller/components/controller/infrastructure/format'

export const GADS_COLUMNS = ['Account', 'Store', 'Status', 'Spend (30 days)', 'Clicks', 'Conversions', '']
export const GADS_NUMERIC = ['Spend (30 days)', 'Clicks', 'Conversions']

const KEY: Record<string, string> = { Account: 'account', Store: 'store', Status: 'status', 'Spend (30 days)': 'spend', Clicks: 'clicks', Conversions: 'conversions' }

// i18n-keys: controller.console.googleAds.columns.*
export const gadsColumns = (t: Translate, columns: string[]) => columns.map(c => (KEY[c] ? t(`googleAds.columns.${KEY[c]}`) : c))
