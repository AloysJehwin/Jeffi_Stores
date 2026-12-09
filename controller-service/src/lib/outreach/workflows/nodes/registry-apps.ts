import { contacts } from './contacts-app'
import { jeffiStores } from './stores-app'
import { showcase } from './showcase-app'
import { team } from './team-app'
import type { NodeExecutor } from './types'

// Executors of this family's new service nodes (WORKFLOW_N8N_NODES.md); nodes/index.ts spreads it.
export const APPS_EXECUTORS: Record<string, NodeExecutor> = {
  showcase,
  contacts,
  jeffi_stores: jeffiStores,
  team,
}
