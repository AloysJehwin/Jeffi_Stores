// A2UI v1.0 (https://a2ui.org/specification/v1.0-a2ui/) as the admin chat uses it: the basic
// catalog only, and only the three messages that draw a surface. Shared by server and browser.

export const A2UI_VERSION = '1.0'
export const A2UI_CATALOG_ID = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json'

/** 'server' surfaces are built by our code; 'model' ones carry components or values the model chose. */
export type SurfaceOrigin = 'server' | 'model'

export type Tone = 'neutral' | 'info' | 'success' | 'warn' | 'danger'

/** Renderer hints, sent in a component's `@metadata.extensions.jeffi` (other renderers ignore them). */
export interface Hints {
  tone?: Tone
  /** A caption drawn as a pill. */
  badge?: boolean
  /** 0..1, drawn as a bar under a Text. */
  progress?: number
  /** A List of Cards laid out as a grid, a List of Rows kept in columns, or a Row of Cards side by side. */
  layout?: 'grid' | 'table' | 'compare'
}

export interface A2uiComponent {
  id: string
  component: string
  [prop: string]: unknown
}

export interface A2uiMessage {
  version: string
  createSurface?: { surfaceId: string; catalogId?: string; metadata?: { extensions?: { jeffi?: { origin?: SurfaceOrigin } } } }
  updateComponents?: { surfaceId: string; components: A2uiComponent[] }
  updateDataModel?: { surfaceId: string; path?: string; value?: unknown }
}

/** One surface as stored in a turn's ui_blocks and drawn by the chat. */
export interface A2uiBlock {
  type: 'a2ui'
  surfaceId: string
  messages: A2uiMessage[]
}

export const A2UI_LIMITS = { components: 800, bytes: 150_000, messages: 4 }

export const surfaceIdOf = (m: A2uiMessage): string | null =>
  m?.createSurface?.surfaceId ?? m?.updateComponents?.surfaceId ?? m?.updateDataModel?.surfaceId ?? null

/** Who composed a surface; anything unmarked gets the model's narrower action list. */
export function originOf(messages: A2uiMessage[]): SurfaceOrigin {
  const create = messages.find(m => m?.createSurface)
  return create?.createSurface?.metadata?.extensions?.jeffi?.origin === 'server' ? 'server' : 'model'
}

export const isA2uiBlock = (b: unknown): b is A2uiBlock =>
  !!b && (b as A2uiBlock).type === 'a2ui' && typeof (b as A2uiBlock).surfaceId === 'string' && Array.isArray((b as A2uiBlock).messages)

/** Adds a streamed message to the blocks of a turn, starting a block per new surface. */
export function appendMessage<T extends { type: string }>(blocks: T[], message: A2uiMessage): (T | A2uiBlock)[] {
  const surfaceId = surfaceIdOf(message)
  if (!surfaceId) return blocks
  const i = blocks.findIndex(b => isA2uiBlock(b) && b.surfaceId === surfaceId)
  if (i < 0) return [...blocks, { type: 'a2ui', surfaceId, messages: [message] }]
  const block = blocks[i] as unknown as A2uiBlock
  const next: (T | A2uiBlock)[] = [...blocks]
  next[i] = { ...block, messages: [...block.messages, message] }
  return next
}

// ── URLs ─────────────────────────────────────────────────────────────────────

const UNSAFE_CHARS = /[\u0000- \u007f\\]/

function cleanUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const url = input.trim()
  return url && url.length <= 2048 && !UNSAFE_CHARS.test(url) ? url : null
}

const dotSegments = (path: string) => /(^|\/)(\.|%2e){1,2}(\/|$)/i.test(path.split(/[?#]/)[0])

/** An in-panel path: /admin…, with nothing that could walk out of it. */
export function safeAppPath(input: unknown): string | null {
  const url = cleanUrl(input)
  return url && /^\/admin($|[/?#])/.test(url) && !dotSegments(url) ? url : null
}

/** What a link may open: an in-panel path or an https URL. */
export function safeLinkUrl(input: unknown): string | null {
  const url = cleanUrl(input)
  if (!url) return null
  return /^https:\/\/[^/]/i.test(url) ? url : safeAppPath(url)
}

/** What Image / Video / AudioPlayer may load: https, or a static file path (never an API route). */
export function safeMediaUrl(input: unknown): string | null {
  const url = cleanUrl(input)
  if (!url) return null
  if (/^https:\/\/[^/]/i.test(url)) return url
  return /^\/(?!\/)/.test(url) && !/^\/api(\/|$|\?)/i.test(url) && !dotSegments(url) ? url : null
}
