import { recordEvent } from '../../events'
import { getList } from '../../lists'
import { outreachPool } from '../../db'
import { normalizePhone } from '../../phone'
import type { OutreachContact } from '../../types'
import { resolvePath } from '../template'
import { actorOf, errText } from './shared'
import { FORMATS, formatWhen, parseWhen, UNIT_MS } from './time'
import type { NodeContext, NodeExecutor } from './types'

const store = () => import('../../agent/store')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const strList = (v: unknown, max: number, len: number): string[] => [...new Set((Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string').map(x => x.trim().slice(0, len)).filter(Boolean))].slice(0, max)

/** The fields of a contact a workflow may read: no address or consent evidence. */
export const contactView = (c: OutreachContact) => ({ id: c.id, name: c.owner_name ?? c.business_name, business_name: c.business_name, category: c.category, city: c.city, language: c.language, status: c.status, kind: c.kind ?? 'lead', list_id: c.list_id })

export const dataLookup: NodeExecutor = {
  async execute(ctx) {
    const kind = String(ctx.config.kind ?? 'contact')
    const ref = String(ctx.config.ref ?? '').trim()
    const found = (record: Record<string, unknown>) => ({ kind: 'next' as const, port: 'found', output: { found: true, kind, record } })
    const missing = (error?: string) => ({ kind: 'next' as const, port: 'not_found', output: { found: false, kind, ...(error ? { error } : {}) } })
    try {
      switch (kind) {
        case 'contact': {
          if (!ref) return found(contactView(ctx.contact))
          const r = await outreachPool().query(`SELECT * FROM outreach_contacts WHERE id::text = $1 OR phone = $2 LIMIT 1`, [UUID.test(ref) ? ref : '', normalizePhone(ref) ?? ref])
          return r.rows[0] ? found(contactView(r.rows[0])) : missing()
        }
        case 'customer': {
          const phone = ref ? (normalizePhone(ref) ?? ref) : ctx.contact.phone
          const c = await (await store()).shopperConsent(phone)
          return c.userId ? found({ userId: c.userId, marketingOptOut: c.marketingOptOut, whatsappOptIn: c.whatsappOptIn }) : missing()
        }
        case 'order': {
          if (!ref) return missing('no_ref')
          const m = await store()
          const o = await m.withFlagshipStore(() => m.loadOrder(ref, ctx.contact.phone))
          return o ? found({ ...o.ref }) : missing()
        }
        case 'product': {
          if (!ref) return missing('no_ref')
          const m = await store()
          const p = await m.withFlagshipStore(() => m.getProduct(ref))
          return p ? found(p) : missing()
        }
        default:
          return missing('unknown_kind')
      }
    } catch (e) {
      return missing(errText(e))
    }
  },
}

/** `$.a.b[0].c` (or `a.b.0.c`) against parsed JSON; '' when it is not there. */
export function jsonPath(json: unknown, path: string): unknown {
  const p = path.trim().replace(/^\$\.?/, '').replace(/\[(\d+)\]/g, '.$1').replace(/^\./, '')
  if (!p) return json
  return resolvePath(json, p) ?? ''
}

export const dataTransform: NodeExecutor = {
  async execute(ctx) {
    let json: unknown
    const source = String(ctx.config.source ?? '').trim()
    if (source) {
      try {
        json = JSON.parse(source)
      } catch {
        json = undefined
      }
    }
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(obj(ctx.config.values))) {
      const name = k.trim()
      if (!VAR_NAME.test(name)) continue
      out[name] = typeof v === 'string' && v.trim().startsWith('$') ? (json === undefined ? '' : jsonPath(json, v)) : v
    }
    return { kind: 'next', port: 'out', vars: out, output: { ...out } }
  },
}

export const dataDate: NodeExecutor = {
  async execute(ctx) {
    const base = String(ctx.config.base ?? '').trim() ? parseWhen(ctx.config.base) : ctx.now
    if (!base) return { kind: 'next', port: 'error', output: { ok: false, error: 'invalid_date' } }
    const op = String(ctx.config.op ?? 'add')
    const amount = Number(ctx.config.amount ?? 1)
    const unit = UNIT_MS[String(ctx.config.unit ?? 'days')]
    let d = base
    if (op !== 'format') {
      if (!Number.isFinite(amount) || !unit) return { kind: 'next', port: 'error', output: { ok: false, error: 'invalid_amount' } }
      d = new Date(base.getTime() + (op === 'subtract' ? -1 : 1) * amount * unit)
    }
    const format = (FORMATS as readonly string[]).includes(String(ctx.config.format)) ? String(ctx.config.format) : 'iso'
    const formatted = formatWhen(d, format)
    const name = String(ctx.config.name ?? '').trim()
    return { kind: 'next', port: 'out', ...(VAR_NAME.test(name) ? { vars: { [name]: formatted } } : {}), output: { iso: d.toISOString(), formatted, epoch: Math.floor(d.getTime() / 1000) } }
  },
}

const fail = (error: string) => ({ kind: 'next' as const, port: 'error', output: { ok: false, error } })

/** A contact is on one list: this moves it, and only to a list of its own program. */
export const listAdd: NodeExecutor = {
  async execute(ctx) {
    const listId = String(ctx.config.listId ?? '').trim()
    try {
      const list = listId ? await getList(listId) : null
      if (!list) return fail('list_not_found')
      if (list.program !== ctx.contact.program) return fail('wrong_program')
      await outreachPool().query(`UPDATE outreach_contacts SET list_id = $2, updated_at = now() WHERE id = $1`, [ctx.contact.id, list.id])
      await recordEvent(ctx.contact.id, 'lead_updated', { actor: actorOf(ctx), data: { fields: ['list_id'], listId: list.id, from: ctx.contact.list_id } })
      return { kind: 'next', port: 'ok', output: { ok: true, listId: list.id, from: ctx.contact.list_id } }
    } catch (e) {
      return fail(errText(e))
    }
  },
}

const extraOf = (c: NodeContext['contact']) => obj(c.extra)

/** Tags live in the contact's `extra.tags` (jsonb): up to 20, each up to 40 characters. */
export const contactTag: NodeExecutor = {
  async execute(ctx) {
    const tags = strList(ctx.config.tags, 10, 40)
    if (!tags.length) return fail('no_tags')
    const have = strList(extraOf(ctx.contact).tags, 20, 40)
    const next = ctx.config.mode === 'remove' ? have.filter(t => !tags.includes(t)) : [...new Set([...have, ...tags])].slice(0, 20)
    try {
      await outreachPool().query(`UPDATE outreach_contacts SET extra = jsonb_set(COALESCE(extra, '{}'::jsonb), '{tags}', $2::jsonb), updated_at = now() WHERE id = $1`, [ctx.contact.id, JSON.stringify(next)])
      await recordEvent(ctx.contact.id, 'lead_updated', { actor: actorOf(ctx), data: { fields: ['tags'] } })
      return { kind: 'next', port: 'ok', output: { ok: true, tags: next } }
    } catch (e) {
      return fail(errText(e))
    }
  },
}

/** Notes share `extra.notes` with the agents' updateLead note: the last 20 are kept. */
export const contactNote: NodeExecutor = {
  async execute(ctx) {
    const text = String(ctx.config.text ?? '').trim().slice(0, 500)
    if (!text) return fail('empty_note')
    const old = Array.isArray(extraOf(ctx.contact).notes) ? (extraOf(ctx.contact).notes as unknown[]) : []
    const notes = [...old, { at: ctx.now.toISOString(), text }].slice(-20)
    try {
      await outreachPool().query(`UPDATE outreach_contacts SET extra = jsonb_set(COALESCE(extra, '{}'::jsonb), '{notes}', $2::jsonb), updated_at = now() WHERE id = $1`, [ctx.contact.id, JSON.stringify(notes)])
      await recordEvent(ctx.contact.id, 'lead_updated', { actor: actorOf(ctx), data: { fields: ['note'] } })
      return { kind: 'next', port: 'ok', output: { ok: true } }
    } catch (e) {
      return fail(errText(e))
    }
  },
}
