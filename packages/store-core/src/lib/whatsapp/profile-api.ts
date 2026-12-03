import 'server-only'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { savedCatalog, catalogAccess, listCatalogs, type CatalogRef } from '@/lib/social/catalog'
import { WhatsAppConnectError, friendly, refreshProfile } from '@/lib/messaging/meta-connect'
import {
  PROFILE_VERTICALS, connectWabaCatalog, disconnectWabaCatalog, getCommerceSettings, getDisplayName, getFullBusinessProfile, listWabaCatalogs, requestDisplayName,
  setCommerceSettings, updateBusinessProfile, uploadTemplateSample,
} from '@/lib/messaging/meta-graph'
import { reportMetaAuthError } from '@/lib/messaging/meta-token'
import { getTenantSender } from '@/lib/messaging/tenant-senders'
import { parseBody } from '@/lib/shared/validate'
import { billingTenantId } from '@/lib/tenancy/tenant-context'

// Post-gate bodies of the WhatsApp business profile, display name and catalog routes (the number's own Meta profile).

const MAX_PHOTO_BYTES = 5 * 1024 * 1024

async function link() {
  const tenantId = await billingTenantId()
  const sender = await getTenantSender(tenantId, 'whatsapp', 'customer')
  const c = sender?.provider === 'meta' ? sender.config : null
  if (!c?.access_token || !c.phone_number_id) throw new WhatsAppConnectError('No WhatsApp number is connected.', 404)
  return { tenantId, token: String(c.access_token), phoneId: String(c.phone_number_id), wabaId: c.waba_id ? String(c.waba_id) : null }
}

function fail(e: unknown) {
  if (!(e instanceof WhatsAppConnectError)) void reportMetaAuthError(e).catch(() => {})
  const f = friendly(e)
  return NextResponse.json({ error: f.message }, { status: f.status })
}

/** Run a handler against the linked number; any Meta or link error becomes the readable JSON error. */
async function guarded(fn: () => Promise<NextResponse>) {
  try {
    return await fn()
  } catch (e) {
    return fail(e)
  }
}

export const getProfile = () =>
  guarded(async () => {
    const { token, phoneId } = await link()
    const [profile, name] = await Promise.all([getFullBusinessProfile(phoneId, token), getDisplayName(phoneId, token).catch(() => ({}))])
    return NextResponse.json({ profile, name, verticals: PROFILE_VERTICALS })
  })

const url = z.string().trim().max(256).regex(/^https?:\/\/\S+$/i, 'Websites must start with http:// or https://')
const ProfileSchema = z.object({
  about: z.string().trim().min(1).max(139).optional(),
  description: z.string().trim().max(512).optional(),
  address: z.string().trim().max(256).optional(),
  email: z.union([z.literal(''), z.string().trim().email().max(128)]).optional(),
  vertical: z.union([z.literal(''), z.enum(PROFILE_VERTICALS)]).optional(),
  websites: z.array(url).max(2).optional(),
})

export const patchProfile = (request: Request) =>
  guarded(async () => {
    const parsed = parseBody(ProfileSchema, await request.json().catch(() => null))
    if (!parsed.ok) return parsed.response
    const { tenantId, token, phoneId } = await link()
    await updateBusinessProfile(phoneId, token, parsed.data)
    await refreshProfile(tenantId).catch(() => {})
    return NextResponse.json({ profile: await getFullBusinessProfile(phoneId, token) })
  })

export const putProfilePhoto = (request: Request) =>
  guarded(async () => {
    const file = (await request.formData().catch(() => null))?.get('file')
    if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a photo.' }, { status: 400 })
    if (!['image/jpeg', 'image/png'].includes(file.type)) return NextResponse.json({ error: 'The photo must be a JPEG or PNG.' }, { status: 400 })
    if (file.size > MAX_PHOTO_BYTES) return NextResponse.json({ error: 'The photo must be under 5 MB.' }, { status: 400 })
    const { tenantId, token, phoneId } = await link()
    const handle = await uploadTemplateSample(token, Buffer.from(await file.arrayBuffer()), file.type, file.name || 'profile')
    await updateBusinessProfile(phoneId, token, { profile_picture_handle: handle })
    await refreshProfile(tenantId).catch(() => {})
    return NextResponse.json({ profile: await getFullBusinessProfile(phoneId, token) })
  })

const NameSchema = z.object({ name: z.string().trim().min(3).max(200) })

export const postDisplayName = (request: Request) =>
  guarded(async () => {
    const parsed = parseBody(NameSchema, await request.json().catch(() => null))
    if (!parsed.ok) return parsed.response
    const { token, phoneId } = await link()
    await requestDisplayName(phoneId, token, parsed.data.name)
    return NextResponse.json({ name: await getDisplayName(phoneId, token) })
  })

async function commercePayload() {
  const { token, phoneId, wabaId } = await link()
  if (!wabaId) throw new WhatsAppConnectError('This number has no WhatsApp account id on file. Link it again.', 409)
  const [connected, settings, suggested, available] = await Promise.all([
    listWabaCatalogs(wabaId, token),
    getCommerceSettings(phoneId, token).catch(() => ({})),
    savedCatalog().catch(() => null),
    catalogAccess(null).then(a => (a ? listCatalogs(a) : [])).catch((): CatalogRef[] => []),
  ])
  return { connected, settings, suggested, available }
}

export const getCommerce = () => guarded(async () => NextResponse.json(await commercePayload()))

const CatalogSchema = z.object({ catalogId: z.string().regex(/^\d{5,30}$/) })
const SettingsSchema = z.object({ isCatalogVisible: z.boolean().optional(), isCartEnabled: z.boolean().optional() })

export const postCatalog = (request: Request) =>
  guarded(async () => {
    const parsed = parseBody(CatalogSchema, await request.json().catch(() => null))
    if (!parsed.ok) return parsed.response
    const { token, wabaId } = await link()
    if (!wabaId) throw new WhatsAppConnectError('This number has no WhatsApp account id on file. Link it again.', 409)
    await connectWabaCatalog(wabaId, token, parsed.data.catalogId)
    return NextResponse.json(await commercePayload())
  })

export const deleteCatalog = (request: Request) =>
  guarded(async () => {
    const parsed = parseBody(CatalogSchema, await request.json().catch(() => null))
    if (!parsed.ok) return parsed.response
    const { token, wabaId } = await link()
    if (!wabaId) throw new WhatsAppConnectError('This number has no WhatsApp account id on file. Link it again.', 409)
    await disconnectWabaCatalog(wabaId, token, parsed.data.catalogId)
    return NextResponse.json(await commercePayload())
  })

export const patchCommerceSettings = (request: Request) =>
  guarded(async () => {
    const parsed = parseBody(SettingsSchema, await request.json().catch(() => null))
    if (!parsed.ok) return parsed.response
    const { token, phoneId } = await link()
    await setCommerceSettings(phoneId, token, { is_catalog_visible: parsed.data.isCatalogVisible, is_cart_enabled: parsed.data.isCartEnabled })
    return NextResponse.json(await commercePayload())
  })
