// Every items-engine executor by node type; keys match node-manifest/core-*.ts.

import type { ItemsNodeExecutor } from '../types'
import { CORE_EXECUTORS } from './core'
import { DATA_EXECUTORS } from './data'
import { FILE_EXECUTORS } from './files'
import { FLOW_EXECUTORS } from './flow'
import { TOTP_EXECUTORS } from './totp'
import { TRIGGER_EXECUTORS } from './triggers'

export const ITEMS_EXECUTORS: Record<string, ItemsNodeExecutor> = {
  ...TRIGGER_EXECUTORS,
  ...FLOW_EXECUTORS,
  ...CORE_EXECUTORS,
  ...DATA_EXECUTORS,
  ...FILE_EXECUTORS,
  ...TOTP_EXECUTORS,
}
