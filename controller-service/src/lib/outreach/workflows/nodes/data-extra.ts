import { resolvePath } from '../template'
import { evalMath } from './math'
import type { NodeResult } from '../types'
import type { NodeExecutor } from './types'

const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/
const BLOCKED = new Set(['__proto__', 'constructor', 'prototype'])
const MAX_JSON_IN = 100_000
const MAX_JSON_OUT = 20_000
const MAX_KEYS = 40

const fail = (error: string): NodeResult => ({ kind: 'next', port: 'error', output: { ok: false, error } })
const nameOf = (v: unknown) => {
  const n = String(v ?? '').trim()
  return VAR_NAME.test(n) && !BLOCKED.has(n) ? n : ''
}

export const dataMath: NodeExecutor = {
  async execute(ctx) {
    const name = nameOf(ctx.config.name)
    if (!name) return fail('invalid_name')
    const r = evalMath(ctx.config.expression)
    if (!r.ok) return fail(r.error)
    const raw = ctx.config.decimals
    const decimals = raw === undefined || raw === '' || raw === null ? null : Number(raw)
    let value = r.value
    if (decimals !== null) {
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 10) return fail('invalid_decimals')
      value = Number(value.toFixed(decimals))
    }
    return { kind: 'next', port: 'ok', vars: { [name]: value }, output: { ok: true, result: value } }
  },
}

export const dataRandom: NodeExecutor = {
  async execute(ctx) {
    const name = nameOf(ctx.config.name)
    if (!name) return { kind: 'fail', error: 'invalid_name' }
    if (ctx.config.mode === 'integer') {
      const lo = Number(ctx.config.min ?? 1)
      const hi = Number(ctx.config.max ?? 100)
      if (!Number.isInteger(lo) || !Number.isInteger(hi) || hi < lo) return { kind: 'fail', error: 'invalid_range' }
      const value = lo + Math.floor(Math.random() * (hi - lo + 1))
      return { kind: 'next', port: 'out', vars: { [name]: value }, output: { value } }
    }
    const values = [...new Set((Array.isArray(ctx.config.values) ? ctx.config.values : []).filter((v: unknown): v is string => typeof v === 'string').map((v: string) => v.trim()).filter(Boolean))].slice(0, 50)
    if (!values.length) return { kind: 'fail', error: 'no_values' }
    const value = values[Math.min(values.length - 1, Math.floor(Math.random() * values.length))]
    return { kind: 'next', port: 'out', vars: { [name]: value }, output: { value } }
  },
}

export const dataJson: NodeExecutor = {
  async execute(ctx) {
    const name = nameOf(ctx.config.name)
    if (ctx.config.mode === 'stringify') {
      const path = String(ctx.config.variable ?? '').trim().replace(/^vars\./, '')
      if (!path) return fail('no_variable')
      const vars = (ctx.scope as { vars?: unknown }).vars
      const value = resolvePath(vars, path)
      if (value === undefined) return fail('unknown_variable')
      let json: string | undefined
      try {
        json = JSON.stringify(value)
      } catch {
        json = undefined
      }
      if (json === undefined) return fail('not_serialisable')
      if (json.length > MAX_JSON_OUT) return fail('too_large')
      const target = name || nameOf(`${path.split('.')[0]}_json`)
      return { kind: 'next', port: 'ok', ...(target ? { vars: { [target]: json } } : {}), output: { ok: true, json } }
    }
    const source = String(ctx.config.source ?? '').trim()
    if (!source) return fail('no_source')
    if (source.length > MAX_JSON_IN) return fail('too_large')
    let parsed: unknown
    try {
      parsed = JSON.parse(source)
    } catch {
      return fail('invalid_json')
    }
    if (JSON.stringify(parsed).length > MAX_JSON_OUT) return fail('too_large')
    if (name) return { kind: 'next', port: 'ok', vars: { [name]: parsed }, output: { ok: true, value: parsed } }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail('name_required')
    const vars: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (nameOf(k) && Object.keys(vars).length < MAX_KEYS) vars[k] = v
    }
    return { kind: 'next', port: 'ok', vars, output: { ...vars, ok: true } }
  },
}
