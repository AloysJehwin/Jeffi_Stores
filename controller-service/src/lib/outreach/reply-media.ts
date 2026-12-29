import type { CloudInboundMessage } from '@jeffi/api-contracts'

// What a WhatsApp reply carried besides words, as the webhooks pass it on (refs) and as a workflow or the agent sees it once
// kept (ReplyMedia). Pure: reply-files.ts downloads and keeps the files.

export const REPLY_MEDIA_KINDS = ['image', 'video', 'audio', 'voice', 'document', 'sticker'] as const
export type ReplyMediaKind = (typeof REPLY_MEDIA_KINDS)[number]

/** One file on an inbound message: the provider's media id (AWS, Meta) or link (Twilio). */
export interface InboundMediaRef {
  kind: ReplyMediaKind
  mime: string
  ref: string
  name?: string
  caption?: string
}

export interface ReplyLocation {
  lat: number
  lng: number
  name?: string
  address?: string
}

export interface ReplyContactCard {
  name: string
  phones: string[]
}

/** A file from the reply once handled: kept (url to our copy) or not (url empty, error says why). */
export interface ReplyMedia {
  kind: ReplyMediaKind
  mime: string
  url: string
  name?: string
  caption?: string
  size?: number
  kept: boolean
  fileId?: string
  error?: string
}

/** A file that was not kept, with why. */
export const notKept = (r: InboundMediaRef, error: string): ReplyMedia => ({
  kind: r.kind,
  mime: r.mime,
  url: '',
  ...(r.name ? { name: r.name } : {}),
  ...(r.caption ? { caption: r.caption } : {}),
  kept: false,
  error,
})

const MAX_REFS = 10
const bareMime = (m: unknown) => (typeof m === 'string' ? m.split(';')[0].trim().toLowerCase() : '')
const clip = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN)

/** The kind from the mime type, when the provider does not say (Twilio). WhatsApp stickers are webp; voice notes ogg/opus. */
export function mediaKindOf(mime: string, hint?: string | null): ReplyMediaKind {
  const m = bareMime(mime)
  if (hint === 'sticker' || m === 'image/webp') return 'sticker'
  if (hint === 'voice') return 'voice'
  if (m.startsWith('image/')) return 'image'
  if (m.startsWith('video/')) return 'video'
  if (m.startsWith('audio/')) return hint === 'audio' ? 'audio' : /ogg|opus/.test(m) ? 'voice' : 'audio'
  return 'document'
}

/** A picture among the files they sent: a photo, or one sent as a file. A sticker is none. */
export const isPicture = (f: { kind?: unknown; mime?: unknown }) => f.kind === 'image' || (f.kind === 'document' && String(f.mime).startsWith('image/'))

const ref = (kind: ReplyMediaKind, mime: string, id: string, name?: string, caption?: string): InboundMediaRef => ({
  kind,
  mime: bareMime(mime) || 'application/octet-stream',
  ref: id,
  ...(name ? { name } : {}),
  ...(caption ? { caption } : {}),
})

/** The file on a WhatsApp Cloud message (AWS forwards Meta's): one at most. Meta marks a voice note audio.voice. */
export function mediaRefsFromCloud(m: CloudInboundMessage): InboundMediaRef[] {
  const audio = m.audio as (CloudInboundMessage['audio'] & { voice?: boolean }) | undefined
  if (m.image?.id) return [ref('image', m.image.mime_type ?? 'image/jpeg', m.image.id, undefined, clip(m.image.caption, 1000))]
  if (m.video?.id) return [ref('video', m.video.mime_type ?? 'video/mp4', m.video.id, undefined, clip(m.video.caption, 1000))]
  // Without the flag (older payloads), ogg/opus is a voice note.
  if (audio?.id) return [ref(audio.voice === true ? 'voice' : audio.voice === false ? 'audio' : mediaKindOf(audio.mime_type ?? 'audio/ogg'), audio.mime_type ?? 'audio/ogg', audio.id)]
  if (m.document?.id) return [ref('document', m.document.mime_type ?? 'application/octet-stream', m.document.id, clip(m.document.filename, 200), clip(m.document.caption, 1000))]
  if (m.sticker?.id) return [ref('sticker', m.sticker.mime_type ?? 'image/webp', m.sticker.id)]
  return []
}

export function locationFromCloud(m: CloudInboundMessage): ReplyLocation | null {
  const l = m.location
  return l && Number.isFinite(num(l.latitude)) && Number.isFinite(num(l.longitude))
    ? { lat: num(l.latitude), lng: num(l.longitude), ...(clip(l.name, 200) ? { name: clip(l.name, 200) } : {}), ...(clip(l.address, 300) ? { address: clip(l.address, 300) } : {}) }
    : null
}

export function contactsFromCloud(m: CloudInboundMessage): ReplyContactCard[] {
  return (m.contacts ?? []).slice(0, 5).map(c => ({
    name: clip(c.name?.formatted_name, 120) ?? '',
    phones: (c.phones ?? []).map(p => clip(p.phone ?? p.wa_id, 40)).filter((p): p is string => !!p).slice(0, 5),
  }))
}

/** Twilio's MediaUrlN / MediaContentTypeN. A contact card comes as a vCard file: a document here, but the Drive takes no vCards, so it is not kept. */
export function mediaRefsFromTwilio(params: Record<string, string>): InboundMediaRef[] {
  const n = Math.min(Number(params.NumMedia) || 0, MAX_REFS)
  return Array.from({ length: n }, (_, i) => ({ url: params[`MediaUrl${i}`], mime: params[`MediaContentType${i}`] || '' }))
    .filter(x => typeof x.url === 'string' && /^https:\/\//.test(x.url))
    .map(x => ref(mediaKindOf(x.mime), x.mime, x.url))
}

export function locationFromTwilio(params: Record<string, string>): ReplyLocation | null {
  const lat = num(params.Latitude)
  const lng = num(params.Longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const name = clip(params.Label, 200)
  const address = clip(params.Address, 300)
  return { lat, lng, ...(name ? { name } : {}), ...(address ? { address } : {}) }
}

/** The Team WhatsApp inbound's items (Meta, AWS and Twilio on the team number). */
export function mediaRefsFromTeam(items: { ref: string; mime?: string | null; filename?: string | null; kind?: string | null; caption?: string | null }[]): InboundMediaRef[] {
  return items.slice(0, MAX_REFS).filter(i => typeof i.ref === 'string' && i.ref).map(i => {
    const mime = bareMime(i.mime) || 'application/octet-stream'
    const kind = i.kind === 'document' ? 'document' : i.kind === 'video' ? 'video' : i.kind === 'image' ? 'image' : mediaKindOf(mime, i.kind === 'audio' ? null : i.kind)
    return ref(kind, mime, i.ref, clip(i.filename, 200), clip(i.caption, 1000))
  })
}

/** What the reply event and a waiting step's item carry: every file, the first one's link and kind, the place or card. */
export function replyMediaFields(media: ReplyMedia[], extra: { location?: ReplyLocation | null; contacts?: ReplyContactCard[] } = {}) {
  const first = media[0]
  return {
    media: media.map(m => ({
      kind: m.kind,
      mime: m.mime,
      url: m.url,
      ...(m.name ? { name: m.name } : {}),
      ...(m.caption ? { caption: m.caption } : {}),
      ...(m.size ? { size: m.size } : {}),
      ...(m.kept ? {} : { kept: false, ...(m.error ? { error: m.error } : {}) }),
    })),
    mediaUrl: first?.url ?? '',
    mediaKind: first?.kind ?? '',
    ...(extra.location ? { location: extra.location } : {}),
    ...(extra.contacts?.length ? { contacts: extra.contacts } : {}),
  }
}

/** A reply output that carried nothing (a timeout, a send that never went). */
export const NO_REPLY_MEDIA = { media: [] as ReturnType<typeof replyMediaFields>['media'], mediaUrl: '', mediaKind: '' }

/** The media fields an event put on a step's item: what a waiting step passes on. */
export function mediaFieldsOf(d: Record<string, unknown>) {
  const media = Array.isArray(d.media) ? (d.media as ReturnType<typeof replyMediaFields>['media']) : []
  return {
    media,
    mediaUrl: typeof d.mediaUrl === 'string' ? d.mediaUrl : '',
    mediaKind: typeof d.mediaKind === 'string' ? d.mediaKind : '',
    ...(d.location && typeof d.location === 'object' ? { location: d.location } : {}),
    ...(Array.isArray(d.contacts) && d.contacts.length ? { contacts: d.contacts } : {}),
  }
}

const LABEL: Record<ReplyMediaKind, string> = { image: 'photo', video: 'video', audio: 'audio', voice: 'voice note', document: 'document', sticker: 'sticker' }

/** The lines a stored message (the chat the agent reads) gets for what came with the words `text`. */
export function mediaLines(media: ReplyMedia[], extra: { location?: ReplyLocation | null; contacts?: ReplyContactCard[] } = {}, text = ''): string[] {
  const lines = media.map(m => {
    const what = [LABEL[m.kind], m.name].filter(Boolean).join(': ')
    return m.kept ? `[${what}, kept at ${m.url}]` : `[${what}, not kept${m.error ? `: ${m.error}` : ''}]`
  })
  const l = extra.location
  // The Cloud text of a location message is the place already.
  if (l && !text.includes(`${l.lat},${l.lng}`)) lines.push(`[location: ${[l.name, l.address, `${l.lat},${l.lng}`].filter(Boolean).join(' · ')}]`)
  for (const c of extra.contacts ?? []) lines.push(`[contact card: ${[c.name, ...c.phones].filter(Boolean).join(' ')}]`)
  return lines
}
