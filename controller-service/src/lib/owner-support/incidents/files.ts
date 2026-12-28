import 'server-only'
import { randomUUID } from 'node:crypto'
import type { Upload } from '@/lib/shared/form-file'
import { putObjectBuffer } from '@/lib/shared/s3'
import { MEDIA_MAX_BYTES, mediaKind, type IncidentFile } from './types'

// Files on an incident, the team's and owners': checked by kind and size, kept in the bucket under the incident.

const safeName = (name: string | null) => (name || 'file').replace(/[^\w.\-]+/g, '_').slice(-80)

/** Pictures, videos, sound and PDFs open in place; anything else downloads. */
export function fileDisposition(f: { name: string; mime: string }): string {
  const kind = mediaKind(f.mime)
  const inline = kind === 'image' || kind === 'video' || kind === 'audio' || f.mime === 'application/pdf'
  return `${inline ? 'inline' : 'attachment'}; filename="${safeName(f.name)}"`
}

export type StoredFile = { ok: true; file: IncidentFile & { key: string } } | { ok: false; status: 413 | 415; error: 'incidents.fileTooLarge' | 'incidents.unsupportedFile' }

/** Checks an upload and stores it under the incident (owners' files in their own folder). */
export async function storeIncidentFile(incidentId: string, up: Upload, folder: 'team' | 'owner'): Promise<StoredFile> {
  const mime = up.mime.split(';')[0].trim().toLowerCase()
  const kind = mediaKind(mime)
  if (!kind) return { ok: false, status: 415, error: 'incidents.unsupportedFile' }
  if (up.bytes.length > MEDIA_MAX_BYTES[kind]) return { ok: false, status: 413, error: 'incidents.fileTooLarge' }
  const name = safeName(up.name)
  const path = `support-incidents/${incidentId}/${folder === 'owner' ? 'owner/' : ''}${randomUUID()}-${name}`
  const key = await putObjectBuffer(path, up.bytes, mime)
  return { ok: true, file: { name, mime, size: up.bytes.length, key } }
}
