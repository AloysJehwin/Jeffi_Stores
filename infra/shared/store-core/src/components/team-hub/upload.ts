import type { AttachmentInput, AttachmentKind, TeamAttachment } from '@/lib/team-hub/types'

const MB = 1024 * 1024
// Mirrors the server's list so a bad pick fails at once; the server stays authoritative.
const IMAGE = ['png', 'jpg', 'jpeg', 'webp', 'gif']
const VIDEO = ['mp4', 'webm', 'mov']
const AUDIO = ['mp3', 'm4a', 'aac', 'ogg', 'wav', 'weba']
const DOCS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'txt']

export const ACCEPT = [
  'image/png,image/jpeg,image/webp,image/gif',
  'video/mp4,video/webm,video/quicktime',
  'audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/webm,audio/wav',
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.mp3,.m4a,.aac,.ogg,.wav,.mov',
].join(',')

const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '')
const baseType = (t: string) => t.split(';')[0].trim().toLowerCase()

/** What a file will be, from its type (extension when the type is empty or generic). Null when not allowed. */
export function kindOfFile(file: { name: string; type: string }): AttachmentKind | null {
  const t = baseType(file.type)
  const ext = extOf(file.name)
  if (t && t !== 'application/octet-stream') {
    if (/^image\/(png|jpeg|webp|gif)$/.test(t)) return 'image'
    if (/^video\/(mp4|webm|quicktime)$/.test(t)) return 'video'
    if (/^audio\/(mpeg|mp4|x-m4a|aac|ogg|webm|wav|x-wav|wave)$/.test(t)) return 'audio'
    if (/^(application\/(pdf|msword|vnd\.ms-excel|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.[a-z.]+)|text\/(csv|plain))$/.test(t)) return 'file'
    return null
  }
  if (IMAGE.includes(ext)) return 'image'
  if (VIDEO.includes(ext)) return 'video'
  if (AUDIO.includes(ext)) return 'audio'
  if (DOCS.includes(ext)) return 'file'
  return null
}

/** An instant message for a file the server would refuse, else null. */
export function precheck(file: { name: string; type: string; size: number }): string | null {
  const kind = kindOfFile(file)
  if (!kind) return `${file.name}: this type of file can't be sent`
  if (file.size <= 0) return `${file.name} is empty`
  const max = kind === 'image' ? 10 * MB : 20 * MB
  if (file.size > max) return `${file.name} is larger than ${max / MB} MB`
  return null
}

export interface UploadOpts {
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

/** Multipart POST with progress; rejects with an AbortError when the signal fires. */
export function uploadAttachment(apiBase: string, file: File, { onProgress, signal }: UploadOpts = {}): Promise<TeamAttachment> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const aborted = () => reject(Object.assign(new Error('Upload cancelled'), { name: 'AbortError' }))
    if (signal?.aborted) return aborted()
    xhr.open('POST', `${apiBase}/attachments`)
    xhr.withCredentials = true
    xhr.setRequestHeader('x-requested-with', 'fetch')
    xhr.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total)
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection.'))
    xhr.onabort = aborted
    xhr.onload = () => {
      let data: any = {}
      try {
        data = JSON.parse(xhr.responseText)
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && data.attachment) {
        onProgress?.(1)
        resolve(data.attachment as TeamAttachment)
      } else reject(new Error(data.error ?? 'Upload failed'))
    }
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
}

export interface MediaMeta {
  duration?: number
  width?: number
  height?: number
}

/** Width/height of an image, duration of audio or video; {} when the browser can't tell in time. */
export function readMeta(file: File, kind: AttachmentKind | null): Promise<MediaMeta> {
  if (!kind || kind === 'file' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return Promise.resolve({})
  return new Promise(resolve => {
    const url = URL.createObjectURL(file)
    let done = false
    const finish = (m: MediaMeta) => {
      if (done) return
      done = true
      URL.revokeObjectURL?.(url)
      resolve(m)
    }
    setTimeout(() => finish({}), 2500)
    if (kind === 'image') {
      const img = new Image()
      img.onload = () => finish({ width: img.naturalWidth, height: img.naturalHeight })
      img.onerror = () => finish({})
      img.src = url
      return
    }
    const el = document.createElement(kind === 'video' ? 'video' : 'audio')
    el.preload = 'metadata'
    el.onloadedmetadata = () => {
      const d = Number.isFinite(el.duration) ? Math.round(el.duration) : undefined
      finish(kind === 'video' ? { duration: d, width: (el as HTMLVideoElement).videoWidth, height: (el as HTMLVideoElement).videoHeight } : { duration: d })
    }
    el.onerror = () => finish({})
    el.src = url
  })
}

export const toInput = (a: TeamAttachment, name: string, meta: MediaMeta, voice = false): AttachmentInput => ({
  key: a.key,
  name,
  ...(meta.duration != null ? { duration: meta.duration } : {}),
  ...(meta.width != null ? { width: meta.width, height: meta.height } : {}),
  ...(voice ? { voice: true } : {}),
})

export const clockTime = (s: number) => {
  const n = Math.max(0, Math.floor(s || 0))
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
}
