import type { NodeResult } from '../types'
import { dryOut, endedByOptOut, failWith, inToolMode, isDry, obj, out, runTool, safely, sendGate, subCtx, text, toolResult } from './apps-shared'
import { nameOf } from '../../lead-facts'
import { isPicture } from '../../reply-media'
import { withRefusal } from '../../send-refusal'
import { sendOnce } from './send-once'
import { attributeMessage } from './shared'
import { showcaseChange, showcaseCompose, showcaseCopy, showcaseFacts, showcasePictures, showcasePreview, showcasePublish, showcaseQa } from './showcase'
import { showcaseDetails } from './showcase-details'
import { isKeepWaiting, isReWait, type KeepWaiting, type NodeContext, type NodeExecutor, type ReWait, type ResumeResult } from './types'

// Showcase (service node): the contact's website, from facts to live. Each operation runs the code of the old Showcase nodes
// (nodes/showcase.ts) and puts its two exits into one: a step that cannot go on fails (the node's "on error" setting decides), and
// what the old exits said stays in the item.

const reasonOf = (o: Record<string, unknown>): string => {
  const missing = Array.isArray(o.missing) && o.missing.length ? `: missing ${o.missing.join(', ')}` : ''
  return `${String(o.error ?? o.summary ?? 'failed')}${missing}`
}

/** An old step's result as this node's: its item on an ok exit (plus `extra`), a failed step on any other. */
function settle(r: NodeResult, okPorts: string[], extra: Record<string, unknown> = {}): NodeResult {
  if (r.kind !== 'next') return r
  const o = (r.output ?? {}) as Record<string, unknown>
  return okPorts.includes(r.port) ? out({ ok: true, ...o, ...extra }) : failWith(reasonOf(o))
}

const flag = (o: Record<string, unknown>, key: string, fallback: boolean): boolean => (o[key] === undefined || o[key] === '' ? fallback : o[key] === true || o[key] === 'true')

const factsConfig = (c: Record<string, unknown>) => ({
  businessName: c.businessName,
  whatTheyDo: c.whatTheyDo,
  city: c.city,
  address: c.address,
  hours: c.hours,
  highlights: c.highlights,
  language: c.language,
})

const outputOf = (r: NodeResult): Record<string, unknown> => ((r.kind === 'next' ? r.output : null) ?? {}) as Record<string, unknown>

/** The ok item of a step that went on, else the failed step to return. */
const itemOf = (r: NodeResult, okPorts: string[]): { item: Record<string, unknown> } | { stop: NodeResult } => {
  if (r.kind !== 'next') return { stop: r }
  const o = outputOf(r)
  return okPorts.includes(r.port) ? { item: o } : { stop: failWith(reasonOf(o)) }
}

/** What sending the link adds to the item. Its own `kind` (preview) stays out: there it is the kind of business. */
const linkItem = (r: NodeResult): Record<string, unknown> => {
  const { kind: _kind, ...o } = outputOf(r)
  return o
}

interface CreateSteps {
  sendLink: boolean
  copy: boolean
  pictures: boolean
  design: boolean
  check: boolean
  style: string
  timeoutMinutes: unknown
}

/**
 * Create as an agent's tool. The link goes out as soon as there is a draft; what follows shows on the open preview, so
 * nobody waits for a picture or the design, and no later step can turn a link that went into a failed tool.
 */
async function createAsTool(ctx: NodeContext, want: CreateSteps): Promise<NodeResult> {
  const c = ctx.config
  let sent: Record<string, unknown> | null = null
  if (want.sendLink) {
    const name = text(c.businessName, 120) || text(nameOf(ctx.contact), 120)
    if (!name) return failWith('no_business_name')
    const r = toolResult(await runTool(ctx, 'startPreview', { business_name: name }))
    if (r.kind !== 'next') return r
    sent = { linkSent: true, ...linkItem(r) }
  }
  const saved = await showcaseFacts.execute(subCtx(ctx, factsConfig(c)))
  const facts = itemOf(saved, ['ok'])
  if ('stop' in facts && !sent) return facts.stop
  // Facts the design cannot start with still say what is missing: the agent asks for it.
  const { error: _error, ...known } = outputOf(saved)
  let item: Record<string, unknown> = known
  // Nobody reads an address out on a call.
  if (!sent && !ctx.liveCall) {
    const link = await showcasePreview.execute(subCtx(ctx, { language: item.language, businessName: c.businessName, findPictures: want.pictures }))
    if (link.kind === 'next' && link.port === 'ok' && typeof link.output?.previewUrl === 'string') item.previewUrl = link.output.previewUrl
  }
  // A step that fails keeps its own record on the contact (extra.steps); the tool goes on.
  const step = async (exec: NodeExecutor, config: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const r = await exec.execute(subCtx(ctx, config))
    if (r.kind === 'wait') return { ...(r.output ?? {}), design: 'designing' }
    return r.kind === 'next' && r.port === 'ok' ? (r.output ?? {}) : {}
  }
  if (want.copy) item = { ...item, ...(await step(showcaseCopy, { whatTheyDo: item.kind, language: item.language })) }
  if (want.pictures) void showcasePictures.execute(subCtx(ctx, {})).catch(() => {})
  if (want.design) item = { ...item, ...(await step(showcaseCompose, { style: want.style, timeoutMinutes: want.timeoutMinutes })) }
  else if (want.check) item = { ...item, ...(await step(showcaseQa, {})) }
  if (!ctx.liveCall) return out({ ok: true, ...item, ...sent })
  return out({ ok: true, ...sent, ...(Array.isArray(item.missing) ? { missing: item.missing } : {}), ...(item.design ? { design: item.design } : {}) })
}

async function create(ctx: NodeContext): Promise<NodeResult> {
  const c = ctx.config
  const o = obj(c.options)
  const copy = flag(o, 'writeCopy', true)
  const pictures = flag(o, 'findPictures', true)
  const design = flag(o, 'startDesign', true)
  const check = flag(o, 'designCheck', false)
  const waitForDesign = design && flag(o, 'waitForDesign', false) && !inToolMode(ctx)
  const style = text(o.style, 200)
  const sendLink = flag(o, 'sendPreviewLink', false)
  if (isDry(ctx)) return dryOut('create', { facts: factsConfig(c), sendPreviewLink: sendLink, steps: ['facts', ...(copy ? ['copy'] : []), ...(pictures ? ['pictures'] : []), ...(design ? ['design'] : []), ...(check ? ['design check'] : [])], waitForDesign })
  if (inToolMode(ctx)) return createAsTool(ctx, { sendLink, copy, pictures, design, check, style, timeoutMinutes: o.timeoutMinutes })

  const facts = await showcaseFacts.execute(subCtx(ctx, factsConfig(c)))
  let f = itemOf(facts, ['ok'])
  if ('stop' in f) {
    // The draft exists even when the brief lacks what the design needs; a link to it asks for no design, so it may still go out.
    const o2 = outputOf(facts)
    if (!(sendLink && !design && o2.error === 'brief_incomplete' && typeof o2.siteId === 'string')) return f.stop
    f = { item: o2 }
  }
  let item: Record<string, unknown> = { ...f.item }
  const link = await showcasePreview.execute(subCtx(ctx, { language: item.language, businessName: c.businessName, findPictures: pictures }))
  if (link.kind === 'next' && link.port === 'ok' && typeof link.output?.previewUrl === 'string') item.previewUrl = link.output.previewUrl
  if (sendLink) {
    // The owner's WhatsApp consent, the quotas and the link template are the startPreview tool's own.
    const name = text(c.businessName, 120) || text(nameOf(ctx.contact), 120)
    if (!name) return failWith('no_business_name')
    const blocked = await sendGate(ctx)
    // Theirs to send now, but the site is still made: a person of the team shows it to them.
    if (blocked?.kind === 'end' && blocked.outcome === 'handed_off') item = { ...item, sent: false, reason: 'handed_off' }
    else if (blocked) return blocked
    else {
      const sent = await sendOnce(ctx, { channel: 'whatsapp', replayed: out({ ok: true, replayed: true }), unconfirmed: failWith('send_unconfirmed') }, async () => toolResult(await runTool(ctx, 'startPreview', { business_name: name })))
      if (sent.kind !== 'next') return sent
      item = { ...item, ...linkItem(sent) }
    }
  }
  if (copy) {
    const r = itemOf(await showcaseCopy.execute(subCtx(ctx, { whatTheyDo: item.kind, language: item.language })), ['ok'])
    if ('stop' in r) return r.stop
    item = { ...item, ...r.item }
  }
  if (pictures) {
    const r = itemOf(await showcasePictures.execute(subCtx(ctx, {})), ['ok'])
    if ('stop' in r) return r.stop
    item = { ...item, ...r.item }
  }
  if (design) {
    const d = await showcaseCompose.execute(subCtx(ctx, { style, timeoutMinutes: o.timeoutMinutes }))
    if (d.kind === 'wait') {
      if (waitForDesign) return { ...d, output: { ...item, ...(d.output ?? {}) } }
      return out({ ok: true, ...item, ...(d.output ?? {}), design: 'designing' })
    }
    const s = itemOf(d, ['ok'])
    if ('stop' in s) return s.stop
    item = { ...item, ...s.item }
  }
  if (check) {
    const q = itemOf(await showcaseQa.execute(subCtx(ctx, {})), ['ok'])
    if ('stop' in q) return q.stop
    item = { ...item, ...q.item }
  }
  return out({ ok: true, ...item })
}

async function get(ctx: NodeContext): Promise<NodeResult> {
  const r = await runTool(ctx, 'getSiteStatus', {})
  if (!r.ok) return failWith(r.error ?? 'failed')
  const status = (r.data ?? {}) as Record<string, unknown>
  const link = ctx.config.includePreviewLink !== false && ctx.config.includePreviewLink !== 'false'
  if (!link || !status.started || status.published || ctx.liveCall || isDry(ctx)) return out({ ok: true, ...status })
  // The link is minted fresh each time (build.startDraft is idempotent); a draft that cannot give one still reports its status.
  const p = await showcasePreview.execute(subCtx(ctx, { language: ctx.config.language }))
  const pv = outputOf(p)
  return out({ ok: true, ...status, ...(typeof pv.previewUrl === 'string' ? { previewUrl: pv.previewUrl } : {}) })
}

/** A picture they sent on WhatsApp onto the site (agent/tools/picture.ts): the tool works on the chat's channel. */
async function picture(ctx: NodeContext): Promise<NodeResult> {
  const c = ctx.config
  const as = ['logo', 'photo', 'work'].includes(String(c.useAs)) ? String(c.useAs) : 'logo'
  let file = text(c.picture, 300)
  const caption = text(c.caption, 200)
  if (isDry(ctx)) return dryOut('picture', { as, file })
  // Right after a reply only that reply's own picture counts: an older one was sent for something else.
  const reply = obj(ctx.scope.json).media
  if (!file && Array.isArray(reply)) {
    const pictures = reply.map(obj).filter(isPicture)
    file = text(pictures.find(f => f.kept !== false)?.url, 300)
    if (!file) return failWith(pictures.length ? 'picture_not_kept' : 'no_picture')
  }
  const r = await runTool(ctx, 'usePicture', { as, ...(file ? { file } : {}), ...(caption ? { caption } : {}) }, 'whatsapp')
  // A work photo waits with the site until there are enough: nothing failed, and trying again would add it twice.
  if (r.error === 'not_shown' && as === 'work') return out({ ok: true, placed: '', summary: 'Kept with their work photos. The page does not show it yet.' })
  if (!r.ok) return failWith(r.error ?? 'failed')
  const d = (r.data ?? {}) as Record<string, unknown>
  return out({ ok: true, placed: d.placed ?? as, summary: typeof d.note === 'string' ? d.note : '' })
}

export const showcase: NodeExecutor = {
  execute: safely(endedByOptOut(async ctx => {
    const c = ctx.config
    const resource = String(c.resource ?? 'site')
    const op = `${resource}.${String(c.operation ?? (resource === 'advanced' ? 'copy' : 'create'))}`
    switch (op) {
      case 'site.create':
        return create(ctx)
      case 'site.get':
        return get(ctx)
      case 'site.update': {
        const instruction = text(c.instruction, 300)
        if (instruction.length < 3) return failWith('no_instruction')
        if (isDry(ctx)) return dryOut('update', { instruction })
        return settle(await showcaseChange.execute(subCtx(ctx, { instruction })), ['done'])
      }
      case 'site.details':
        return showcaseDetails.execute(ctx)
      case 'site.picture':
        return picture(ctx)
      case 'site.send_link': {
        const kind = ['preview', 'live', 'claim'].includes(String(c.link)) ? String(c.link) : 'preview'
        // Asked again, the preview goes only when the owner lost it; the tool says alreadySent otherwise.
        const resend = c.resend === true || c.resend === 'true'
        if (isDry(ctx)) return dryOut('send_link', { kind, resend })
        const blocked = await sendGate(ctx)
        if (blocked) return blocked
        const t0 = new Date(ctx.now.getTime() - 1000)
        const args = { kind, ...(resend ? { resend: true } : {}) }
        // An agent may send more than once in a step: the replay marker is for workflow steps only.
        if (inToolMode(ctx)) return toolResult(await runTool(ctx, 'sendLink', args), { kind })
        return sendOnce(ctx, { channel: 'whatsapp', replayed: out({ ok: true, replayed: true }), unconfirmed: failWith('send_unconfirmed') }, async () => {
          const r = await withRefusal(() => runTool(ctx, 'sendLink', args))
          if (r.ok) await attributeMessage(ctx, t0)
          return toolResult(r, { kind })
        })
      }
      case 'site.publish': {
        if (isDry(ctx)) return dryOut('publish', {})
        const r = await showcasePublish.execute(subCtx(ctx, {}, ['publishSite']))
        // Still being designed: it goes live when the design ends. A tool call reports that and goes on; a workflow waits for it.
        if (r.kind === 'wait' && inToolMode(ctx)) return out({ ok: true, publishQueued: true })
        return settle(r, ['ok'])
      }
      case 'advanced.preview':
        if (isDry(ctx)) return dryOut('preview', { businessName: c.businessName, language: c.language })
        return settle(await showcasePreview.execute(subCtx(ctx, { businessName: c.businessName, language: c.language })), ['ok'])
      case 'advanced.copy':
        if (isDry(ctx)) return dryOut('copy', { whatTheyDo: c.whatTheyDo, language: c.language })
        return settle(await showcaseCopy.execute(subCtx(ctx, { whatTheyDo: c.whatTheyDo, language: c.language })), ['ok'])
      case 'advanced.pictures':
        if (isDry(ctx)) return dryOut('pictures', {})
        return settle(await showcasePictures.execute(subCtx(ctx, {})), ['ok'])
      case 'advanced.compose': {
        if (isDry(ctx)) return dryOut('compose', { style: c.style })
        const r = await showcaseCompose.execute(subCtx(ctx, { style: c.style, timeoutMinutes: c.timeoutMinutes }))
        if (r.kind === 'wait' && inToolMode(ctx)) return out({ ok: true, ...(r.output ?? {}), design: 'designing' })
        return settle(r, ['ok'])
      }
      case 'advanced.qa':
        if (isDry(ctx)) return dryOut('qa', {})
        return settle(await showcaseQa.execute(subCtx(ctx, {})), ['ok'])
      default:
        return failWith('unknown_operation')
    }
  })),

  async resume(ctx, event): Promise<ResumeResult | KeepWaiting | ReWait> {
    const c = ctx.config
    const publishing = c.resource === 'site' && c.operation === 'publish'
    const r = await (publishing ? showcasePublish : showcaseCompose).resume!(ctx, event)
    if (isKeepWaiting(r) || isReWait(r)) return r
    // A wait that ends badly leaves by the error exit (no edge there: the run fails with the reason).
    if (r.port !== 'ok') return { port: 'error', output: { ok: false, ...(r.output ?? {}) } }
    let output: Record<string, unknown> = { ok: true, ...(r.output ?? {}) }
    // Create asked for the design check: it runs on the design that just landed.
    if (!publishing && c.operation === 'create' && flag(obj(c.options), 'designCheck', false)) {
      const q = await showcaseQa.execute(subCtx(ctx, {}))
      if (q.kind !== 'next' || q.port !== 'ok') return { port: 'error', output: { ok: false, error: reasonOf((q.kind === 'next' ? q.output : {}) as Record<string, unknown>) } }
      output = { ...output, ...(q.output ?? {}) }
    }
    return { port: 'out', output }
  },
}
