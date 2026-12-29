import { pool } from '../suppression'
import type { Segment } from '../types'

/** The dataset that holds a scenario's people, or null before it is set up. */
export async function scenarioDatasetId(key: string): Promise<string | null> {
  const r = await pool().query(`SELECT id FROM ecom_campaign_datasets WHERE source = 'platform' AND source_ref->>'scenario' = $1 ORDER BY created_at LIMIT 1`, [key])
  return r.rows[0]?.id ?? null
}

/** Everybody in that dataset, in the form the sender takes. Never without a dataset: an empty list would mean every contact there is. */
export async function scenarioAudience(key: string): Promise<Segment | null> {
  const id = await scenarioDatasetId(key)
  return id ? { id: '', name: key, description: null, dataset_ids: [id], rules: { match: 'all', conditions: [] }, created_at: '', updated_at: '' } : null
}
