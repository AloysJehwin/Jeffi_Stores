import type { JsonDraftConfig } from '@/lib/admin/json-drafts'

// New Meta campaign wizard drafts: fields = MadsDraftFields { spec, step, product }.
export const MADS_CAMPAIGN_DRAFTS: JsonDraftConfig = {
  table: 'mads_campaign_drafts',
  type: 'meta_ads_campaign',
  readScope: 'meta_ads:read',
  writeScope: 'meta_ads_campaigns:write',
  noun: 'campaign draft',
  listColumns: `d.fields->'spec'->>'objective' AS objective, (d.fields->>'step')::int AS step`,
}
