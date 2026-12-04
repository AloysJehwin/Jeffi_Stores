import { outreachPool } from '../../db'
import { RUN_META_KEY, RUN_META_MAX_KEYS, RUN_META_MAX_VALUE } from '../node-manifest/run-meta'
import { errText } from './shared'
import type { NodeExecutor } from './types'

const BLOCKED = new Set(['__proto__', 'constructor', 'prototype'])

/** Merges (never replaces) string pairs into workflow_runs.meta: at most 20 keys on the run, values cut at 200 characters. */
export const runMeta: NodeExecutor = {
  async execute(ctx) {
    const raw = (ctx.config.values && typeof ctx.config.values === 'object' && !Array.isArray(ctx.config.values) ? ctx.config.values : {}) as Record<string, unknown>
    const pairs: Record<string, string> = {}
    let dropped = 0
    for (const [k, v] of Object.entries(raw)) {
      const key = k.trim()
      if (!RUN_META_KEY.test(key) || BLOCKED.has(key) || v == null || typeof v === 'object') {
        dropped++
        continue
      }
      pairs[key] = String(v).slice(0, RUN_META_MAX_VALUE)
    }
    let cur: { rows: any[] }
    try {
      cur = await outreachPool().query(`SELECT meta FROM workflow_runs WHERE id = $1`, [ctx.run.id])
    } catch (e) {
      return { kind: 'fail', error: `run_meta: ${errText(e)}` }
    }
    const meta: Record<string, string> = { ...((cur.rows[0]?.meta as Record<string, string> | null) ?? {}) }
    let saved = 0
    for (const [k, v] of Object.entries(pairs)) {
      if (!(k in meta) && Object.keys(meta).length >= RUN_META_MAX_KEYS) {
        dropped++
        continue
      }
      meta[k] = v
      saved++
    }
    if (saved) {
      try {
        await outreachPool().query(`UPDATE workflow_runs SET meta = $2::jsonb WHERE id = $1`, [ctx.run.id, JSON.stringify(meta)])
      } catch (e) {
        return { kind: 'fail', error: `run_meta: ${errText(e)}` }
      }
    }
    return { kind: 'next', port: 'out', output: { saved, dropped } }
  },
}
