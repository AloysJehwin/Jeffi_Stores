import 'server-only'
import { query, queryOne } from '@/lib/shared/db'
import { gjson, jsonInit } from './client'
import { workspaceToken } from './connection'
import { docToText, textToDoc, type GoogleDocument } from './docs-text'
import { WorkspaceError } from './errors'
import { docIdFrom, docUrl, MAX_DOC_CHARS, type DocLink } from './doc-types'

// Google Docs API (the `documents` scope): a doc made from one field's text, read back when asked.

const API = 'https://docs.googleapis.com/v1/documents'

export async function docLink(key: string): Promise<DocLink | null> {
  const row = await queryOne<{ doc_id: string; title: string }>(`SELECT doc_id, title FROM google_doc_links WHERE link_key = $1`, [key])
  return row ? { docId: row.doc_id, title: row.title, url: docUrl(row.doc_id) } : null
}

const saveDocLink = (key: string, docId: string, title: string, adminId: string) =>
  query(
    `INSERT INTO google_doc_links (link_key, doc_id, title, created_by_admin_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (link_key) DO UPDATE SET doc_id = EXCLUDED.doc_id, title = EXCLUDED.title, updated_at = now()`,
    [key, docId, title.slice(0, 255), adminId]
  )

async function fetchDoc(token: string, docId: string): Promise<GoogleDocument> {
  return gjson<GoogleDocument>(token, `${API}/${encodeURIComponent(docId)}`)
}

/** Open the field's doc, or make one holding `text`. An existing doc is never overwritten. */
export async function editInDocs(input: { key: string | null; title: string; text: string; fresh: boolean; adminId: string; review?: boolean }): Promise<DocLink & { existed: boolean }> {
  const token = await workspaceToken('docs', input.review)
  if (input.key && !input.fresh) {
    const linked = await docLink(input.key)
    if (linked) {
      const alive = await fetchDoc(token, linked.docId).then(
        () => true,
        err => {
          if (err instanceof WorkspaceError && err.code === 'not_found') return false
          throw err
        }
      )
      if (alive) return { ...linked, existed: true }
    }
  }
  const title = input.title.trim().slice(0, 200) || 'Untitled'
  const created = await gjson<{ documentId: string }>(token, API, jsonInit('POST', { title }))
  const { requests } = textToDoc(input.text.slice(0, MAX_DOC_CHARS))
  if (requests.length) await gjson(token, `${API}/${created.documentId}:batchUpdate`, jsonInit('POST', { requests }))
  if (input.key) await saveDocLink(input.key, created.documentId, title, input.adminId)
  return { docId: created.documentId, title, url: docUrl(created.documentId), existed: false }
}

/** The doc's text. `link` is a pasted Google Docs address (import), which then becomes the field's doc. */
export async function readDoc(input: { key: string | null; docId?: string | null; link?: string | null; adminId: string; review?: boolean }): Promise<DocLink & { text: string }> {
  let docId = input.link != null ? docIdFrom(input.link) : (input.docId ?? (input.key ? (await docLink(input.key))?.docId : null))
  if (input.link != null && !docId) throw new WorkspaceError('invalid', 'Paste the address of a Google Doc')
  if (!docId) throw new WorkspaceError('invalid', 'No Google Doc is linked to this text yet')
  docId = docIdFrom(docId)
  if (!docId) throw new WorkspaceError('invalid', 'Invalid Google Doc')
  const token = await workspaceToken('docs', input.review)
  const doc = await fetchDoc(token, docId)
  const text = docToText(doc)
  if (text.length > MAX_DOC_CHARS) throw new WorkspaceError('invalid', 'This document is too long for this field')
  const title = doc.title || 'Untitled'
  if (input.key && input.link != null) await saveDocLink(input.key, docId, title, input.adminId)
  return { docId, title, url: docUrl(docId), text }
}
