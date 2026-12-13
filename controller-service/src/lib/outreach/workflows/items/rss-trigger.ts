// n8n's RSS Feed Trigger (core.rssFeedReadTrigger). Its poll times sit in workflow_schedules like a Schedule Trigger's; at each
// fire the feed is read and one run starts with the entries published after the node's last seen date (static data
// lastItemDate, else lastTimeChecked). The first check only notes the time, so activating a workflow replays nothing.

import { outreachPool } from '../../db'
import { startRun } from '../runs'
import type { WorkflowNode } from '../types'
import { itemsHttpRequest } from './http'
import { fetchFeed } from './nodes/core'
import { feedUrlOf } from './nodes/triggers'
import { staticData } from './runtime'

const MAX_ENTRIES = 200

export type RssPoll = { status: 'started'; runId: string } | { status: 'none' | 'skipped' }

export async function pollRssTrigger(workflowId: string, nodeId: string, fireAt: Date, now: Date): Promise<RssPoll> {
  const r = await outreachPool().query(`SELECT v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id WHERE w.id = $1`, [workflowId])
  const node = ((r.rows[0]?.graph?.nodes ?? []) as WorkflowNode[]).find(n => n.id === nodeId && n.type === 'core.rssFeedReadTrigger' && !n.disabled)
  if (!node) return { status: 'skipped' }
  const entries = await fetchFeed(o => itemsHttpRequest(o), feedUrlOf(node.config?.feedUrl))
  const store = await staticData(workflowId, `node:${node.id}`)
  const seen = Date.parse(String(store.data.lastItemDate ?? store.data.lastTimeChecked ?? now.toISOString()))
  const fresh = entries.filter(e => typeof e.isoDate === 'string' && Date.parse(e.isoDate) > seen).slice(0, MAX_ENTRIES)
  store.data.lastTimeChecked = now.toISOString()
  if (!fresh.length) {
    await store.save()
    return { status: 'none' }
  }
  const res = await startRun({ workflowId, subject: { type: 'none' }, source: 'schedule', sourceRef: `rss:${node.id}:${fireAt.toISOString()}`, startNodeId: node.id, triggerData: { items: fresh }, advance: false })
  if (!('run' in res)) return { status: 'skipped' }
  store.data.lastItemDate = fresh.map(e => String(e.isoDate)).sort().at(-1)
  await store.save()
  return { status: 'started', runId: res.run.id }
}
