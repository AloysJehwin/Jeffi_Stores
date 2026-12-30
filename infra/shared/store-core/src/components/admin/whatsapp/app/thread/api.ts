import { makeOpsApi, WHATSAPP_API } from '@/components/admin/support/ops-api'
import type { ReadyAttachment } from '@/components/chat/Composer'
import { apiProofHeaders } from '@/lib/client/session-guard'
import { UPLOAD_MAX_BYTES } from '@/lib/shared/upload-limits'

/** The WhatsApp page's API: `sessions/<id>/…` maps to `chats/<id>/…` under /api/admin/whatsapp. */
export const wa = makeOpsApi(WHATSAPP_API)

export const chatPath = (id: string, rest = '') => `sessions/${id}${rest ? `/${rest}` : ''}`

export const WINDOW_CLOSED = 'The 24-hour window is closed. Send a template first, or wait for the customer to reply.'

/** 409 window_closed from a send route. */
export const isWindowClosed = (r: { status: number; data?: any }) => r.status === 409 && r.data?.code === 'window_closed'

/** Upload a file to the chat's Drive folder (XHR for progress); resolves with the attachment to send. `words`: the caller's error text. */
export async function uploadChatFile(chatId: string, file: File, onProgress: (pct: number) => void, words = { failed: 'Upload failed', tooLarge: 'Files can be up to 25 MB' }): Promise<ReadyAttachment> {
  if (file.size > UPLOAD_MAX_BYTES) throw new Error(words.tooLarge)
  const url = `${WHATSAPP_API.base}/${WHATSAPP_API.chats}/${chatId}/attachments`
  const proof = await apiProofHeaders('POST', url).catch(() => ({}))
  return new Promise<ReadyAttachment>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.withCredentials = true
    for (const [k, v] of Object.entries(proof as Record<string, string>)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = e => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100))
    xhr.onload = () => {
      let d: any = {}
      try {
        d = JSON.parse(xhr.responseText)
      } catch {
        /* not json */
      }
      if (xhr.status >= 200 && xhr.status < 300 && d.attachment) resolve(d.attachment)
      else reject(new Error(d?.error || (xhr.status === 413 ? words.tooLarge : words.failed)))
    }
    xhr.onerror = () => reject(new Error(words.failed))
    const fd = new FormData()
    fd.append('file', file)
    xhr.send(fd)
  })
}

/** Download link for a same-origin attachment route. */
export const downloadHref = (url: string) => (url.startsWith('/api/') ? `${url}${url.includes('?') ? '&' : '?'}download=1` : url)

/** Turn http(s) links in text into pieces: [{ text }, { href, text }, …]. */
export function linkify(text: string): Array<{ text: string; href?: string }> {
  const out: Array<{ text: string; href?: string }> = []
  let last = 0
  for (const m of text.matchAll(/https?:\/\/[^\s<]+[^\s<.,;:!?)\]]/g)) {
    const i = m.index ?? 0
    if (i > last) out.push({ text: text.slice(last, i) })
    out.push({ text: m[0], href: m[0] })
    last = i + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

export const clockLabel = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
