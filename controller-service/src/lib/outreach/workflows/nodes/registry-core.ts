import { flowNoop } from './flow'
import { flowDedupe } from './flow-extra'
import { googleCalendar, googleGmail, googleSheets } from './google-service'
import { listAggregate, listCompare, listDedupe, listFilter, listLimit, listMerge, listSort, listSplitOut } from './lists'
import { flowWait } from './wait-node'
import type { NodeExecutor } from './types'

// Executors of this family's new service nodes (WORKFLOW_N8N_NODES.md); nodes/index.ts spreads it. The older types keep their
// executors in index.ts as aliases; the nodes here run the same code, so an upgraded node does what it did.

/** Remove Duplicates: one list, or the contacts an earlier run of this workflow already let through. */
const removeDuplicates: NodeExecutor = {
  execute: ctx => (ctx.config.operation === 'runs' ? flowDedupe : listDedupe).execute(ctx),
}

export const CORE_EXECUTORS: Record<string, NodeExecutor> = {
  'flow.wait': flowWait,
  'flow.noop': flowNoop,
  'data.filter': listFilter,
  'data.sort': listSort,
  'data.limit': listLimit,
  'data.remove_duplicates': removeDuplicates,
  'data.split_out': listSplitOut,
  'data.aggregate': listAggregate,
  'data.merge_lists': listMerge,
  'data.compare': listCompare,
  'google.gmail': googleGmail,
  'google.calendar': googleCalendar,
  'google.sheets': googleSheets,
}
