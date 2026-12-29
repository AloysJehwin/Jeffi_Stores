// Every surface is checked before it leaves the server: our own rules (basic catalog only, an
// allow-list of actions and functions, safe URLs), then the official A2UI processor in strict mode
// for the schema and component graph. The chat applies both again before drawing.
// See infra/docs/adr/0003-admin-agent.md.

import { analyzeRegex } from '@a2ui/web_core'
import { MessageProcessor, STRICT_VALIDATION } from '@a2ui/web_core/processing'
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1'
import {
  A2UI_CATALOG_ID, A2UI_LIMITS, A2UI_VERSION, originOf, safeLinkUrl, safeMediaUrl,
  type A2uiComponent, type A2uiMessage, type SurfaceOrigin,
} from './protocol'

export const COMPONENT_NAMES = [
  'Text', 'Image', 'Icon', 'Video', 'AudioPlayer', 'Row', 'Column', 'List', 'Card', 'Tabs', 'Modal', 'Divider',
  'Button', 'TextField', 'CheckBox', 'ChoicePicker', 'Slider', 'DateTimeInput',
]

/** Functions allowed inside a value or a check; openUrl only ever as a Button's action. */
const VALUE_FUNCTIONS = new Set([
  'formatString', 'formatNumber', 'formatCurrency', 'formatDate', 'pluralize', 'required', 'regex', 'length',
  'numeric', 'email', 'and', 'or', 'not', '@index',
])

/** What a Button may dispatch. Approving and rejecting are never available to a model-composed surface. */
const CHAT_EVENTS = ['send_message', 'submit_form', 'pick_option', 'open_modal']
export const ALLOWED_EVENTS: Record<SurfaceOrigin, ReadonlySet<string>> = {
  model: new Set(CHAT_EVENTS),
  server: new Set([...CHAT_EVENTS, 'approve_action', 'reject_action']),
}

const MEDIA_PROPS: Record<string, string[]> = { Image: ['url'], Video: ['url', 'posterUrl'], AudioPlayer: ['url'] }
const MESSAGE_KEYS = ['createSurface', 'updateComponents', 'updateDataModel'] as const

export interface ValidateOptions {
  /** Text of the tool results a model surface may take https URLs from; omit to skip that check. */
  sources?: string
}

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Every value a binding could resolve to: the pointer itself, or each match of a template-relative key. */
function boundValues(data: unknown, path: string): unknown[] {
  const parts = path.split('/').filter(Boolean).map(p => p.replace(/~1/g, '/').replace(/~0/g, '~'))
  if (path.startsWith('/')) {
    let at: any = data
    for (const p of parts) at = at?.[p]
    return at === undefined ? [] : [at]
  }
  const key = parts[parts.length - 1]
  const found: unknown[] = []
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk)
    else if (isObject(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (k === key) found.push(x)
        walk(x)
      }
    }
  }
  walk(data)
  return found
}

/** The URL appears whole in the text, not as the start of a longer one. */
export function listedIn(sources: string, url: string): boolean {
  for (let i = sources.indexOf(url); i >= 0; i = sources.indexOf(url, i + 1)) {
    if (/^(?:$|["'\s)<>\]},\\|])/.test(sources.charAt(i + url.length))) return true
  }
  return false
}

function checkUrl(value: unknown, kind: 'link' | 'media', data: unknown, origin: SurfaceOrigin, opts: ValidateOptions): string | null {
  const values = isObject(value) && typeof value['@path'] === 'string' ? boundValues(data, value['@path']) : [value]
  for (const v of values) {
    if (v === '' || v == null) continue
    const safe = kind === 'link' ? safeLinkUrl(v) : safeMediaUrl(v)
    if (!safe) return `URL not allowed: ${String(typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 80)}`
    // A model must not invent an external address (it could carry store data out in the query string).
    if (origin === 'model' && opts.sources !== undefined && /^https:/i.test(safe) && !listedIn(opts.sources, safe)) {
      return `URL is not from a tool result: ${safe.slice(0, 80)}`
    }
  }
  return null
}

function checkComponent(c: A2uiComponent, origin: SurfaceOrigin, data: unknown, opts: ValidateOptions): string[] {
  const errors: string[] = []
  const at = `${c.component}#${c.id}`
  if (!COMPONENT_NAMES.includes(c.component)) return [`${at}: component is not in the basic catalog`]
  if ('@catalogId' in c) errors.push(`${at}: @catalogId is not allowed`)
  // The chat never asks for secrets, so no surface may draw a password box.
  if (c.component === 'TextField' && c.variant === 'obscured') errors.push(`${at}: obscured fields are not allowed`)

  // `template` marks formatString arguments, whose ${…} expressions can call functions too.
  const walk = (v: unknown, template = false) => {
    if (typeof v === 'string') {
      if (template && /openUrl/.test(v)) errors.push(`${at}: openUrl is only allowed as a Button action`)
      return
    }
    if (Array.isArray(v)) return v.forEach(x => walk(x, template))
    if (!isObject(v)) return
    const fn = v['@call']
    if (typeof fn === 'string' && !VALUE_FUNCTIONS.has(fn)) errors.push(`${at}: function ${fn} is not allowed here`)
    // A check's pattern runs against what the admin types: only the portable, backtracking-safe dialect, and written out.
    if (fn === 'regex') {
      const pattern = isObject(v.args) ? v.args.pattern : undefined
      const found = typeof pattern === 'string' ? analyzeRegex(pattern) : null
      if (!found) errors.push(`${at}: a regex pattern must be a literal string`)
      else if (!found.ok) errors.push(`${at}: regex pattern refused (${found.reason})`)
    }
    if ('@catalogId' in v) errors.push(`${at}: @catalogId is not allowed`)
    Object.values(v).forEach(x => walk(x, template || fn === 'formatString'))
  }

  for (const [key, value] of Object.entries(c)) {
    if (c.component === 'Button' && key === 'action') {
      const action = value as any
      if (action?.functionCall) {
        const call = action.functionCall
        if (call['@call'] !== 'openUrl') errors.push(`${at}: only openUrl may be called by a Button`)
        else {
          const bad = checkUrl(call.args?.url, 'link', data, origin, opts)
          if (bad) errors.push(`${at}: ${bad}`)
        }
      } else if (!ALLOWED_EVENTS[origin].has(action?.event?.name)) {
        errors.push(`${at}: action ${String(action?.event?.name)} is not allowed`)
      } else walk(action.event)
      continue
    }
    if (key !== '@metadata') walk(value)
  }

  for (const prop of MEDIA_PROPS[c.component] ?? []) {
    if (c[prop] === undefined) continue
    const bad = checkUrl(c[prop], 'media', data, origin, opts)
    if (bad) errors.push(`${at}.${prop}: ${bad}`)
  }
  return errors
}

/** Our own rules: envelope, limits, catalog, actions, functions and URLs. */
export function ruleErrors(messages: A2uiMessage[], opts: ValidateOptions = {}): string[] {
  if (!Array.isArray(messages) || !messages.length || messages.length > A2UI_LIMITS.messages) return ['Wrong number of messages']
  if (JSON.stringify(messages).length > A2UI_LIMITS.bytes) return ['Surface is too large']

  const create = messages[0]?.createSurface
  if (!create) return ['The first message must be createSurface']
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(create.surfaceId ?? '')) return ['Bad surfaceId']
  if (create.catalogId !== A2UI_CATALOG_ID) return ['Only the basic catalog is allowed']
  if ((create as any).sendDataModel) return ['sendDataModel is not allowed']

  const components: A2uiComponent[] = []
  let data: unknown = (create as any).dataModel
  for (const [i, m] of messages.entries()) {
    const keys = Object.keys(m ?? {}).filter(k => k !== 'version')
    const key = keys[0] as (typeof MESSAGE_KEYS)[number]
    if (m?.version !== A2UI_VERSION || keys.length !== 1 || !MESSAGE_KEYS.includes(key)) return [`Message ${i} is not an allowed A2UI message`]
    if (i > 0 && (key === 'createSurface' || (m[key] as any)?.surfaceId !== create.surfaceId)) return ['A surface is created once and updated by id']
    const list = (m[key] as any)?.components
    if (Array.isArray(list)) components.push(...list)
    if (key === 'updateDataModel') {
      const { path = '/', value } = m.updateDataModel!
      if (path !== '/') return ['The data model is set as a whole']
      data = value
    }
  }
  if (!components.length) return ['No components']
  if (components.length > A2UI_LIMITS.components) return ['Too many components']

  const origin = originOf(messages)
  return components.flatMap(c => (isObject(c) ? checkComponent(c as A2uiComponent, origin, data, opts) : ['Bad component'])).slice(0, 8)
}

/** The reasons to refuse a surface; empty when it may be sent and drawn. */
export function validateSurface(messages: A2uiMessage[], opts: ValidateOptions = {}): string[] {
  const ours = ruleErrors(messages, opts)
  if (ours.length) return ours
  try {
    const processor = new MessageProcessor([basicCatalog], undefined, { validationConfig: STRICT_VALIDATION })
    const errors = processor.processMessagesWithErrors(structuredClone(messages))
    return errors.slice(0, 8).map((e: any) => `${e.error?.code ?? 'ERROR'}: ${e.error?.path ?? ''} ${e.error?.message ?? ''}`.slice(0, 300))
  } catch (e: any) {
    return [String(e?.message || e).slice(0, 300)]
  }
}
