import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { updateWaChat } from '@/lib/whatsapp/chats'
import { isMetaWaChat } from '@/lib/whatsapp/scope'
import { agentRef } from '../../http'
import { getSessionRow } from '../../sessions'
import { listAgents, assignChat } from '../assign'
import { searchCatalog } from '../catalog'
import { buildOpsContext } from '../context'
import { linkOrCreateCustomer } from '../customer'
import { inboxErrorResponse } from '../errors'
import { addNote, listNotes } from '../notes'
import type { ChatCtx } from './ctx'

// Post-gate bodies of the inbox operations routes, shared by the Support routes (customers:*) and the WhatsApp page
// routes (whatsapp:*). The route does the gate; the record scopes (orders, quotations...) are checked here for both.

const CLOSED = () => NextResponse.json({ error: 'This chat is closed' }, { status: 409 })

/**
 * Guard for a staff send: an open chat passes; a closed meta WhatsApp chat is reopened (ctx.session refreshed);
 * any other closed chat is refused with 409.
 */
export async function reopenOrRefuse(ctx: ChatCtx): Promise<NextResponse | null> {
  if (ctx.session.status === 'open') return null
  if (!isMetaWaChat(ctx.session)) return CLOSED()
  await updateWaChat(ctx.session.id, { status: 'open' })
  ctx.session = (await getSessionRow(ctx.session.id)) ?? { ...ctx.session, status: 'open', closed_at: null }
  return null
}

// The operations panel beside a chat: customer, orders, quotations, payments, dues, WhatsApp window.
export async function chatContext({ session }: ChatCtx) {
  try {
    return NextResponse.json(await buildOpsContext(session))
  } catch (err) {
    console.error('[support] context GET', err)
    return NextResponse.json({ error: 'Could not load the customer details' }, { status: 500 })
  }
}

const customerSchema = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(255).nullish() })

// Create (or link) the customer account for the chat's phone number.
export async function saveChatCustomer(request: NextRequest, ctx: ChatCtx) {
  try {
    const parsed = parseBody(customerSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    await linkOrCreateCustomer(ctx.session, parsed.data)
    const session = (await getSessionRow(ctx.session.id)) ?? ctx.session
    return NextResponse.json({ context: await buildOpsContext(session) })
  } catch (err) {
    const known = inboxErrorResponse(err)
    if (known) return known
    console.error('[support] customer POST', err)
    return NextResponse.json({ error: 'Could not save the customer' }, { status: 500 })
  }
}

// Internal notes: staff only, never sent to the customer.
export async function chatNotes({ session }: ChatCtx) {
  try {
    return NextResponse.json({ notes: await listNotes(session.id) })
  } catch (err) {
    console.error('[support] notes GET', err)
    return NextResponse.json({ error: 'Could not load the notes' }, { status: 500 })
  }
}

const noteSchema = z.object({ body: z.string().trim().min(1).max(4000) })

export async function addChatNote(request: NextRequest, ctx: ChatCtx) {
  try {
    const parsed = parseBody(noteSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const agent = await agentRef(ctx.admin)
    return NextResponse.json({ note: await addNote(ctx.session.id, agent, parsed.data.body) })
  } catch (err) {
    console.error('[support] notes POST', err)
    return NextResponse.json({ error: 'Could not save the note' }, { status: 500 })
  }
}

// Team members a chat can be assigned to.
export async function team() {
  try {
    return NextResponse.json({ agents: await listAgents() })
  } catch (err) {
    console.error('[support] agents GET', err)
    return NextResponse.json({ error: 'Could not load the team' }, { status: 500 })
  }
}

const assignSchema = z.object({ adminId: z.string().uuid().nullable() })

// Assign the chat to a team member (null = unassign).
export async function assignToMember(request: NextRequest, ctx: ChatCtx) {
  try {
    if (ctx.session.status !== 'open') return CLOSED()
    const parsed = parseBody(assignSchema, await request.json().catch(() => ({})))
    if (!parsed.ok) return parsed.response
    const me = await agentRef(ctx.admin)
    const r = await assignChat(ctx.session.id, me, parsed.data.adminId)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 422 })
    return NextResponse.json({ session: r.session })
  } catch (err) {
    console.error('[support] assign POST', err)
    return NextResponse.json({ error: 'Could not assign the chat' }, { status: 500 })
  }
}

// Catalog search for the send-product picker (price and stock from the catalog).
export async function productSearch(request: NextRequest) {
  try {
    return NextResponse.json({ products: await searchCatalog(request.nextUrl.searchParams.get('q') ?? '', 10) })
  } catch (err) {
    console.error('[support] products GET', err)
    return NextResponse.json({ error: 'Search failed' }, { status: 500 })
  }
}

