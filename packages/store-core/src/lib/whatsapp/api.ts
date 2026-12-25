import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { readHistoryQuery } from '@/lib/shared/chat-history'
import { z } from 'zod'
import { hasScope } from '@/lib/auth/scopes'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { WhatsAppConnectError, connectWhatsApp, disconnectWhatsApp, refreshProfile, resyncTemplates, whatsappConnection } from '@/lib/messaging/meta-connect'
import { parseBody } from '@/lib/shared/validate'
import { billingTenantId, resolveTenant } from '@/lib/tenancy/tenant-context'
import { agentAttachments, agentReply } from '@/lib/support/admin'
import { adminAutoTranslate, adminLanguage, agentRef, sseStream, type Admin } from '@/lib/support/http'
import { getInboxSettings, saveInboxSettings } from '@/lib/support/inbox-settings'
import type { WaChatFilter } from '@/lib/support/inbox-types'
import { inboxErrorResponse } from '@/lib/support/inbox/errors'
import type { ChatCtx } from '@/lib/support/inbox/api/ctx'
import { subscribeInbox } from '@/lib/support/events'
import { getSessionDto, getSessionRow } from '@/lib/support/sessions'
import { queryMany, queryOne } from '@/lib/shared/db'
import { reactToMessage } from '@/lib/support/reactions'
import { WA_FILTERS, listWaChats, updateWaChat } from './chats'
import { listChatMessages, markChatRead, messageInChat } from './messages'
import { MAX_MEDIA, MEDIA_KINDS, listChatMedia, type MediaKind } from './media'
import { searchChatMessages } from './search'
import { saveTranslations } from '@/lib/support/messages'
import { classifyText, customerLanguage } from '@/lib/support/lang-detect'
import { translateInbox, translateReply } from '@/lib/support/inbox-translate'
import { isSupportLanguage } from '@/lib/support/types'

// Post-gate bodies of the WhatsApp page routes that have no Support twin.

const viewerOf = (admin: Admin) => ({ role: admin.role, scopes: admin.scopes ?? [] })
const tenantIdOf = () => billingTenantId()

function connectError(e: unknown) {
  if (e instanceof WhatsAppConnectError) return NextResponse.json({ error: e.message }, { status: e.status })
  return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not update WhatsApp' }, { status: 500 })
}

// GET /api/admin/whatsapp: everything the page needs to start.
export async function bootstrap(admin: Admin) {
  try {
    const viewer = viewerOf(admin)
    const [connection, settings] = await Promise.all([whatsappConnection(await tenantIdOf(), viewer), getInboxSettings()])
    return NextResponse.json({
      connection,
      settings,
      me: { adminId: admin.adminId, canWrite: hasScope(admin.role, admin.scopes, 'whatsapp:write'), isOwner: hasScope(admin.role, admin.scopes, 'credentials:write') },
    })
  } catch (err) {
    console.error('[whatsapp] bootstrap GET', err)
    return NextResponse.json({ error: 'Could not load WhatsApp' }, { status: 500 })
  }
}

const connectSchema = z.object({
  code: z.string().trim().min(8).max(2000),
  // Optional: Meta's "Continue with your previous settings" returns a code without the FINISH ids (meta-connect resolves them).
  wabaId: z.string().regex(/^\d{5,30}$/).optional(),
  phoneNumberId: z.string().regex(/^\d{5,30}$/).optional(),
  mode: z.enum(['coexistence', 'cloud']),
  pin: z.string().regex(/^\d{6}$/).optional(),
  // Only sent to Meta as redirect_uri candidates for the code exchange.
  dialogRedirects: z.array(z.string().max(2000).regex(/^https?:\/\//)).max(4).optional(),
  pageUrl: z.string().max(2000).regex(/^https?:\/\//).optional(),
})

// Link the store's own number (Embedded Signup result). Credentials are stored encrypted, never returned.
export async function connect(request: NextRequest, admin: Admin) {
  const parsed = parseBody(connectSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    const connection = await connectWhatsApp({ ...parsed.data, tenantId: await tenantIdOf(), adminId: admin.adminId, viewer: viewerOf(admin) })
    return NextResponse.json({ connection })
  } catch (e) {
    return connectError(e)
  }
}

export async function disconnect(admin: Admin) {
  try {
    const tenantId = await tenantIdOf()
    await disconnectWhatsApp(tenantId)
    return NextResponse.json({ connection: await whatsappConnection(tenantId, viewerOf(admin)) })
  } catch (e) {
    return connectError(e)
  }
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

export const InboxSettingsSchema = z.object({
  aiEnabled: z.boolean(),
  autoReply: z.boolean(),
  autoReplyAfterMinutes: z.number().int().min(1).max(1440),
  threshold: z.number().min(0.5).max(0.99),
  hours: z.object({ days: z.array(z.number().int().min(0).max(6)).min(1).max(7), start: z.string().regex(HHMM), end: z.string().regex(HHMM) }).nullable(),
  followUpHours: z.number().int().min(0).max(24 * 14),
  greeting: z.object({ enabled: z.boolean(), text: z.string().trim().max(1000), idleDays: z.number().int().min(1).max(365) }).refine(g => !g.enabled || !!g.text, { message: 'Write the greeting text first', path: ['text'] }).optional(),
  away: z.object({ enabled: z.boolean(), text: z.string().trim().max(1000), cooldownHours: z.number().int().min(1).max(168) }).refine(a => !a.enabled || !!a.text, { message: 'Write the away text first', path: ['text'] }).optional(),
})

// The store-wide inbox AI settings (auto-reply off by default).
export async function saveSettings(request: NextRequest) {
  const parsed = parseBody(InboxSettingsSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json({ settings: await saveInboxSettings(parsed.data) })
  } catch (err) {
    console.error('[whatsapp] settings PUT', err)
    return NextResponse.json({ error: 'Could not save the settings' }, { status: 500 })
  }
}

// Resubmit the inbox templates to the store's own WhatsApp account (rejected or missing ones).
export async function resubmitTemplates(admin: Admin) {
  const tenantId = await tenantIdOf()
  const viewer = viewerOf(admin)
  try {
    const connection = await whatsappConnection(tenantId, viewer)
    if (!connection.connected) return NextResponse.json({ error: 'Connect a WhatsApp number first.' }, { status: 409 })
    await resyncTemplates(tenantId)
    return NextResponse.json({ connection: await whatsappConnection(tenantId, viewer) })
  } catch (e) {
    const status = e instanceof WhatsAppConnectError ? e.status : 502
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Template sync failed' }, { status })
  }
}

// Pull the display name, photo and about text from Meta again.
export async function refreshConnectionProfile(admin: Admin) {
  try {
    const tenantId = await tenantIdOf()
    await refreshProfile(tenantId)
    return NextResponse.json({ connection: await whatsappConnection(tenantId, viewerOf(admin)) })
  } catch (e) {
    return connectError(e)
  }
}

// GET chats?filter=&label=&q=&cursor=
export async function chatList(request: NextRequest, admin: Admin) {
  try {
    const sp = request.nextUrl.searchParams
    const f = sp.get('filter') as WaChatFilter | null
    return NextResponse.json(
      await listWaChats({
        filter: f && WA_FILTERS.includes(f) ? f : 'all',
        label: sp.get('label'),
        q: sp.get('q'),
        cursor: sp.get('cursor'),
        adminId: admin.adminId,
        limit: Number(sp.get('limit')) || undefined,
      })
    )
  } catch (err) {
    console.error('[whatsapp] chats GET', err)
    return NextResponse.json({ error: 'Could not load the chats' }, { status: 500 })
  }
}

export async function chatGet({ session }: ChatCtx) {
  try {
    const chat = await getSessionDto(session.id)
    return chat ? NextResponse.json({ chat }) : NextResponse.json({ error: 'Session not found' }, { status: 404 })
  } catch (err) {
    console.error('[whatsapp] chat GET', err)
    return NextResponse.json({ error: 'Could not load the chat' }, { status: 500 })
  }
}

const patchSchema = z
  .object({
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
    labels: z.array(z.string().trim().min(1).max(24)).max(10).optional(),
    aiEnabled: z.boolean().optional(),
    status: z.enum(['open', 'closed']).optional(),
    unread: z.boolean().optional(),
  })
  .refine(b => Object.values(b).some(v => v !== undefined), { message: 'Nothing to change' })

// Pin, archive, label, switch the AI, mark unread or close/reopen the chat.
export async function chatPatch(request: NextRequest, { session }: ChatCtx) {
  try {
    const parsed = parseBody(patchSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const chat = await updateWaChat(session.id, parsed.data)
    return chat ? NextResponse.json({ chat }) : NextResponse.json({ error: 'Session not found' }, { status: 404 })
  } catch (err) {
    console.error('[whatsapp] chat PATCH', err)
    return NextResponse.json({ error: 'Could not update the chat' }, { status: 500 })
  }
}

// GET chats/[id]/messages?before=<messageId>&limit=50
export async function messagesGet(request: NextRequest, { admin, session }: ChatCtx) {
  try {
    // Always paged (the newest 50 without ?limit): the chat-history contract.
    const h = readHistoryQuery(request.nextUrl.searchParams)
    if (h === 'bad') return NextResponse.json({ error: 'Bad cursor' }, { status: 400 })
    const lang = await adminLanguage(admin.adminId)
    const page = await listChatMessages(session.id, { before: h?.before ?? null, limit: h?.limit, lang, brand: await currentBrandNameAsync() })
    return NextResponse.json({ ...page, lang, autoTranslate: await adminAutoTranslate(admin.adminId) })
  } catch (err) {
    console.error('[whatsapp] messages GET', err)
    return NextResponse.json({ error: 'Could not load the messages' }, { status: 500 })
  }
}

const postSchema = z
  .object({
    text: z.string().max(4096).optional(),
    attachments: z.array(z.string().uuid()).max(10).optional(),
    replyToId: z.string().uuid().nullish(),
    clientId: z.string().max(64).nullish(),
    customerText: z.object({ lang: z.string().min(2).max(12), text: z.string().min(1).max(4096) }).nullish(),
  })
  .refine(b => !!b.text?.trim() || !!b.attachments?.length, { message: 'Write a message or attach a file' })

// Reply as the agent: text and/or Drive files (from the attachments upload), optionally quoting a message. The text
// goes out as written unless the composer sends the translation the agent reviewed ("Send in customer's language").
export async function messagesPost(request: NextRequest, ctx: ChatCtx) {
  try {
    const parsed = parseBody(postSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const { replyToId } = parsed.data
    if (replyToId && !(await messageInChat(ctx.session.id, replyToId))) return NextResponse.json({ error: 'The message you are replying to is not in this chat' }, { status: 400 })
    const attachments = await agentAttachments({ adminId: ctx.admin.adminId, role: ctx.admin.role, scopes: ctx.admin.scopes ?? [] }, parsed.data.attachments ?? [])
    if (!attachments) return NextResponse.json({ error: 'Attachment not found' }, { status: 400 })
    let session = ctx.session
    // Replying to a closed chat reopens it.
    if (session.status !== 'open') {
      await updateWaChat(session.id, { status: 'open' })
      session = (await getSessionRow(session.id)) ?? session
    }
    const message = await agentReply(session, await agentRef(ctx.admin), {
      text: (parsed.data.text ?? '').trim(),
      clientId: parsed.data.clientId ?? null,
      attachments,
      replyToId: replyToId ?? null,
      customerText: parsed.data.customerText ?? null,
      autoTranslate: false,
    })
    return NextResponse.json({ message })
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[whatsapp] messages POST', err)
    return NextResponse.json({ error: 'Could not send the message' }, { status: 500 })
  }
}

const reactionSchema = z.object({ emoji: z.string().max(8) })

// React to a message ('' removes the reaction).
export async function reaction(request: NextRequest, ctx: ChatCtx, messageId: string) {
  try {
    const parsed = parseBody(reactionSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    if (!z.string().uuid().safeParse(messageId).success || !(await messageInChat(ctx.session.id, messageId))) return NextResponse.json({ error: 'Message not found' }, { status: 404 })
    const me = await agentRef(ctx.admin)
    const message = await reactToMessage(ctx.session.id, messageId, parsed.data.emoji, { adminId: me.adminId, name: me.name })
    return NextResponse.json({ message })
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[whatsapp] reaction POST', err)
    return NextResponse.json({ error: 'Could not react to the message' }, { status: 500 })
  }
}

const translateSchema = z.object({ lang: z.string().refine(isSupportLanguage, 'Unsupported language') })

// Translate one message into `lang`: the cached translation, or one fresh from the cheapest engine that reads it (then cached).
export async function translateMessage(request: NextRequest, ctx: ChatCtx, messageId: string) {
  try {
    const parsed = parseBody(translateSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const { lang } = parsed.data
    const row = z.string().uuid().safeParse(messageId).success ? await queryOne<{ message: string; lang: string | null; translations: Record<string, string> | null }>(`SELECT message, lang, translations FROM support_messages WHERE id = $1 AND session_id = $2`, [messageId, ctx.session.id]) : null
    if (!row) return NextResponse.json({ error: 'Message not found' }, { status: 404 })
    // The chat's language tells a German or French message from English, which share the script.
    const from = classifyText(row.message, ctx.session.customer_lang).lang ?? row.lang
    const cached = row.translations?.[lang]
    if (cached) return NextResponse.json({ translation: { text: cached, lang }, from })
    if (!row.message.trim()) return NextResponse.json({ error: 'Nothing to translate' }, { status: 400 })
    const out = await translateInbox([{ id: messageId, text: row.message }], lang)
    if (out.skipped.length) return NextResponse.json({ error: 'Nothing to translate' }, { status: 400 })
    const text = out.translations[messageId]
    if (!text) return NextResponse.json({ error: 'Could not translate the message', walletEmpty: out.walletEmpty }, { status: out.walletEmpty ? 402 : 502 })
    await saveTranslations(messageId, ctx.session.id, { [lang]: text })
    return NextResponse.json({ translation: { text, lang }, from })
  } catch (err) {
    console.error('[whatsapp] translate POST', err)
    return NextResponse.json({ error: 'Could not translate the message' }, { status: 500 })
  }
}

const batchSchema = z.object({
  lang: z.string().refine(isSupportLanguage, 'Unsupported language'),
  ids: z.array(z.string().uuid()).min(1).max(40),
})

// Translate several of the chat's messages into `lang` at once (the inbox's auto-translate): cached ones come back as
// they are, the rest go through the engines in batches and are cached. `walletEmpty` tells the client to pause.
export async function translateMessages(request: NextRequest, ctx: ChatCtx) {
  try {
    const parsed = parseBody(batchSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const { lang, ids } = parsed.data
    const rows = await queryMany<{ id: string; message: string; translations: Record<string, string> | null }>(
      `SELECT id, message, translations FROM support_messages WHERE session_id = $1 AND id = ANY($2::uuid[]) AND message <> ''`,
      [ctx.session.id, ids]
    )
    const translations: Record<string, string> = {}
    const todo: { id: string; text: string }[] = []
    for (const r of rows) {
      const cached = r.translations?.[lang]
      if (cached) translations[r.id] = cached
      else todo.push({ id: r.id, text: r.message })
    }
    const out = await translateInbox(todo, lang)
    for (const [id, text] of Object.entries(out.translations)) {
      translations[id] = text
      await saveTranslations(id, ctx.session.id, { [lang]: text })
    }
    return NextResponse.json({ translations, skipped: out.skipped, walletEmpty: out.walletEmpty })
  } catch (err) {
    console.error('[whatsapp] translate batch POST', err)
    return NextResponse.json({ error: 'Could not translate the messages' }, { status: 500 })
  }
}

const replySchema = z.object({ text: z.string().trim().min(1).max(4000) })

// The staff reply in the language the customer's recent messages use, for the composer's preview. Nothing is sent.
export async function translateChatReply(request: NextRequest, ctx: ChatCtx) {
  try {
    const parsed = parseBody(replySchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const recent = await queryMany<{ message: string }>(
      `SELECT message FROM support_messages WHERE session_id = $1 AND sender IN ('customer', 'user') AND message <> '' ORDER BY created_at DESC LIMIT 12`,
      [ctx.session.id]
    )
    const lang = customerLanguage(recent.map(r => r.message).reverse(), ctx.session.customer_lang, ctx.session.customer_lang)
    const r = await translateReply(parsed.data.text, lang)
    if (r.same) return NextResponse.json({ lang, same: true, text: parsed.data.text })
    if (!r.text) return NextResponse.json({ error: 'Could not translate the reply', lang, walletEmpty: r.walletEmpty }, { status: r.walletEmpty ? 402 : 502 })
    return NextResponse.json({ lang, same: false, text: r.text })
  } catch (err) {
    console.error('[whatsapp] translate reply POST', err)
    return NextResponse.json({ error: 'Could not translate the reply' }, { status: 500 })
  }
}

// GET chats/[id]/search?q=: matches in the contact's whole thread, newest first.
export async function chatSearch(request: NextRequest, { session }: ChatCtx) {
  try {
    const q = (request.nextUrl.searchParams.get('q') ?? '').trim()
    if (q.length < 2 || q.length > 100) return NextResponse.json({ error: 'Search for 2 to 100 characters' }, { status: 400 })
    return NextResponse.json({ hits: await searchChatMessages(session, q) })
  } catch (err) {
    console.error('[whatsapp] search GET', err)
    return NextResponse.json({ error: 'Could not search the chat' }, { status: 500 })
  }
}

// GET chats/[id]/media?kind=media|docs|links&before=<ISO>&limit=
export async function chatMedia(request: NextRequest, { session }: ChatCtx) {
  try {
    const sp = request.nextUrl.searchParams
    const kind = (sp.get('kind') ?? 'media') as MediaKind
    if (!MEDIA_KINDS.includes(kind)) return NextResponse.json({ error: 'Unknown kind' }, { status: 400 })
    const before = sp.get('before')
    if (before && Number.isNaN(Date.parse(before))) return NextResponse.json({ error: 'Bad cursor' }, { status: 400 })
    const limit = Math.min(Number(sp.get('limit')) || 30, MAX_MEDIA)
    return NextResponse.json(await listChatMedia(session, { kind, before, limit }))
  } catch (err) {
    console.error('[whatsapp] media GET', err)
    return NextResponse.json({ error: 'Could not load the media' }, { status: 500 })
  }
}

// The agent has the chat open: its customer messages are read (blue ticks on WhatsApp).
export async function read({ session }: ChatCtx) {
  try {
    await markChatRead(session)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[whatsapp] read POST', err)
    return NextResponse.json({ error: 'Could not mark the chat read' }, { status: 500 })
  }
}

/** SSE of the store's support events, narrowed to chats on the store's own WhatsApp number (+ { kind: 'hello' }). */
export async function stream(request: NextRequest) {
  const tenant = await resolveTenant().catch(() => null)
  return sseStream(request, async send => {
    send({ kind: 'hello' })
    const known = new Map<string, boolean>()
    let chain: Promise<void> = Promise.resolve()
    const isWa = async (id: string): Promise<boolean> => {
      const hit = known.get(id)
      if (hit !== undefined) return hit
      const r = await queryOne<{ channel: string; wa_provider: string | null }>(`SELECT channel, wa_provider FROM support_sessions WHERE id = $1`, [id]).catch(() => null)
      return remember(id, !!r && r.channel === 'whatsapp' && r.wa_provider === 'meta')
    }
    const remember = (id: string, wa: boolean) => {
      if (known.size > 5000) known.clear()
      known.set(id, wa)
      return wa
    }
    const off = subscribeInbox(tenant?.tenantId ?? null, e => {
      // One at a time so events keep their order while an unknown chat is looked up.
      chain = chain.then(async () => {
        const wa = e.kind === 'session' && e.session.channel !== undefined && e.session.waProvider !== undefined ? remember(e.sessionId, e.session.channel === 'whatsapp' && e.session.waProvider === 'meta') : await isWa(e.sessionId)
        if (wa) send(e)
      }).catch(() => {})
    })
    return off
  })
}
