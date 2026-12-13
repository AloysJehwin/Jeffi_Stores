// n8n's Form Trigger (core.formTrigger): <root>/form/<path> shows the form of the active workflow whose Form Trigger has that
// path (Options > Form Path, else the node id) and starts a run when it is sent; <root>/form-test/<path> does the same for a
// draft that listens for a test event, keeping the submission as the trigger's sample. The page runs no script (CSP), so HTML
// elements and custom CSS cannot act on the visitor's session.

import { NextResponse } from 'next/server'
import { outreachPool } from '../../db'
import { startRun } from '../runs'
import type { WorkflowGraph, WorkflowNode } from '../types'
import { captureSample, formPageUrl, isPlainObject, waitForAnswer } from '../webhooks'
import { cleanPath } from './webhook-trigger'

const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_FILES = 10

type Row = Record<string, unknown>

// A Form Trigger keeps its settings in options; a Wait on form submitted in formOptions.
const opts = (n: WorkflowNode): Row => {
  const o = n.type === 'core.wait' ? n.config?.formOptions : n.config?.options
  return isPlainObject(o) ? (o as Row) : {}
}
export const formPath = (n: WorkflowNode): string => cleanPath(opts(n).path) || n.id
const fieldsOf = (n: WorkflowNode): Row[] => ((n.config?.formFields as { values?: Row[] } | undefined)?.values ?? []).filter(isPlainObject)
const choices = (f: Row): string[] => ((f.fieldOptions as { values?: Row[] } | undefined)?.values ?? []).map(o => String(o?.option ?? '')).filter(Boolean)
const nameOf = (f: Row): string => (f.fieldType === 'hiddenField' ? String(f.fieldName ?? '') : String(f.fieldLabel ?? '')).trim()

const formNode = (graph: WorkflowGraph, path: string): WorkflowNode | null =>
  graph.nodes.find(n => n.type === 'core.formTrigger' && !n.disabled && formPath(n) === cleanPath(path)) ?? null

export async function findForm(path: string, test: boolean): Promise<{ workflowId: string; node: WorkflowNode; name: string; graph: WorkflowGraph } | null> {
  const r = test
    ? await outreachPool().query(
        `SELECT id, name, draft_graph AS graph FROM workflows WHERE scope = 'outreach' AND archived_at IS NULL AND test_listen_until > now()
          AND draft_graph->>'engine' = 'items' ORDER BY test_listen_until DESC`
      )
    : await outreachPool().query(
        `SELECT w.id, w.name, v.graph FROM workflows w JOIN workflow_versions v ON v.id = w.current_version_id
          WHERE w.status = 'active' AND w.scope = 'outreach' AND v.graph->>'engine' = 'items'
            AND jsonb_path_exists(v.graph, '$.nodes[*] ? (@.type == "core.formTrigger")') ORDER BY w.created_at`
      )
  for (const row of r.rows ?? []) {
    const node = formNode(row.graph as WorkflowGraph, path)
    if (node) return { workflowId: row.id, node, name: row.name, graph: row.graph as WorkflowGraph }
  }
  return null
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const SAFE_TAGS = new Set(
  'a abbr article aside b blockquote br caption center cite code col colgroup dd del details div dl dt em figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd label li mark nav ol p pre q s section small span strong sub summary sup table tbody td tfoot th thead time tr u ul wbr'.split(' ')
)
const SAFE_ATTRS = new Set('align alt class colspan color dir height href id lang rel rowspan src style target title width'.split(' '))
// Tags whose contents go too, not only the tags.
const DROP_WITH_CONTENT = new Set('script style iframe object embed noscript template textarea title xmp noembed noframes'.split(' '))
const SAFE_URL = /^(https?:|mailto:|tel:|\/(?!\/)|#|\.{0,2}\/|[^:/?#]*$)/i
// Text keeps well-formed entities (&nbsp;): in a text node they never decode into markup.
const escText = (s: string) => s.replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function safeAttrs(raw: string): string {
  let out = ''
  for (const m of raw.matchAll(/([a-zA-Z][\w:-]*)\s*(?:=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)) {
    const name = m[1].toLowerCase()
    if (!SAFE_ATTRS.has(name)) continue
    const value = (m[2] ?? '').replace(/^["']|["']$/g, '')
    if ((name === 'href' || name === 'src') && !SAFE_URL.test(value.trim())) continue
    if (name === 'style' && /expression|javascript:|url\s*\(|@import/i.test(value)) continue
    out += ` ${name}="${esc(value)}"`
  }
  return out
}

/** Only an allowlist of plain markup survives in an HTML element: every other tag is dropped, all text is escaped. */
export const safeHtml = (html: string) => {
  let out = ''
  let dropping: string | null = null
  // A tag starts with < and a letter (as in a browser); quoted attribute values may hold > .
  for (const part of html.split(/(<\/?[a-zA-Z](?:[^<>"']|"[^"]*"|'[^']*')*>|<[!?][^<>]*>)/)) {
    if (/^<[!?]/.test(part)) continue
    const tag = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)([\s\S]*)>$/.exec(part)
    if (!tag) {
      if (!dropping) out += escText(part)
      continue
    }
    const [, closing, rawName, rest] = tag
    const name = rawName.toLowerCase()
    if (dropping) {
      if (closing && name === dropping) dropping = null
      continue
    }
    if (DROP_WITH_CONTENT.has(name)) {
      if (!closing && !/\/\s*$/.test(rest)) dropping = name
      continue
    }
    if (!SAFE_TAGS.has(name)) continue
    out += closing ? `</${name}>` : `<${name}${safeAttrs(rest)}>`
  }
  return out
}

const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"

export const page = (title: string, body: string, css = '', status = 200) =>
  new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
body{margin:0;background:#f4f4f6;font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1d1d21}
main{max-width:560px;margin:40px auto;background:#fff;border:1px solid #e3e3e8;border-radius:12px;padding:28px}
h1{font-size:22px;margin:0 0 6px}p.d{color:#5b5b66;margin:0 0 20px;white-space:pre-line}
label{display:block;font-weight:600;margin:16px 0 6px}label .r{color:#c0392b}
input[type=text],input[type=email],input[type=number],input[type=password],input[type=date],textarea,select{width:100%;box-sizing:border-box;height:40px;border:1px solid #d3d3da;border-radius:8px;padding:0 12px;font:inherit;background:#fafafb}
textarea{height:110px;padding:10px 12px}.c label{display:flex;gap:8px;font-weight:400;margin:6px 0}
button{margin-top:24px;width:100%;height:42px;border:0;border-radius:8px;background:#5b3df5;color:#fff;font:600 15px system-ui}
.f{color:#8a8a94;font-size:12px;text-align:center;margin-top:18px}.e{color:#c0392b;margin-top:12px}
</style>${css ? `<style>${css.replace(/<\//g, '<\\/')}</style>` : ''}</head><body><main>${body}</main></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' } }
  )

export function renderForm(node: WorkflowNode, error?: string): NextResponse {
  const o = opts(node)
  // A Form page keeps its title and description in options.
  const title = String(node.config?.formTitle || o.formTitle || '') || 'Form'
  const description = node.config?.formDescription || o.formDescription
  const parts: string[] = [`<h1>${esc(title)}</h1>`]
  if (description) parts.push(`<p class="d">${esc(description)}</p>`)
  parts.push('<form method="post" enctype="multipart/form-data">')
  fieldsOf(node).forEach((f, i) => {
    const type = String(f.fieldType ?? 'text')
    const id = `f${i}`
    const name = esc(nameOf(f))
    const req = f.requiredField === true ? ' required' : ''
    const star = f.requiredField === true ? ' <span class="r">*</span>' : ''
    const ph = f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''
    if (type === 'html') return void parts.push(`<div>${safeHtml(String(f.html ?? ''))}</div>`)
    if (type === 'hiddenField') return void parts.push(`<input type="hidden" name="${name}" value="${esc(f.fieldValue)}">`)
    parts.push(`<label for="${id}">${esc(f.fieldLabel)}${star}</label>`)
    if (type === 'textarea') parts.push(`<textarea id="${id}" name="${name}"${ph}${req}></textarea>`)
    else if (type === 'dropdown') parts.push(`<select id="${id}" name="${name}"${f.multiselect === true ? ' multiple' : ''}${req}><option value=""></option>${choices(f).map(c => `<option>${esc(c)}</option>`).join('')}</select>`)
    else if (type === 'checkbox' || type === 'radio') parts.push(`<div class="c">${choices(f).map(c => `<label><input type="${type}" name="${name}" value="${esc(c)}">${esc(c)}</label>`).join('')}</div>`)
    else if (type === 'file') parts.push(`<input id="${id}" type="file" name="${name}"${f.multipleFiles !== false ? ' multiple' : ''}${f.acceptFileTypes ? ` accept="${esc(f.acceptFileTypes)}"` : ''}${req}>`)
    else parts.push(`<input id="${id}" type="${['number', 'email', 'password', 'date'].includes(type) ? type : 'text'}" name="${name}"${ph}${req}>`)
  })
  if (error) parts.push(`<p class="e">${esc(error)}</p>`)
  parts.push(`<button type="submit">${esc(o.buttonLabel || 'Submit')}</button></form>`)
  if (o.appendAttribution !== false) parts.push('<p class="f">Form automated with Jeffi Stores workflows</p>')
  return page(title, parts.join(''), typeof o.customCss === 'string' ? o.customCss : '')
}

/** The submission as n8n's Form Trigger outputs it: one key per field label, files as binary. */
export async function readSubmission(node: WorkflowNode, req: Request): Promise<{ json: Row; binary: Record<string, unknown> } | { error: string }> {
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return { error: 'The form could not be read' }
  }
  const json: Row = {}
  const binary: Record<string, unknown> = {}
  let files = 0
  for (const f of fieldsOf(node)) {
    const type = String(f.fieldType ?? 'text')
    if (type === 'html') continue
    const name = nameOf(f)
    if (!name) continue
    const all = form.getAll(name)
    if (type === 'file') {
      const list = all.filter((v): v is File => typeof v === 'object' && v !== null && 'arrayBuffer' in v && (v as File).size > 0)
      if (f.requiredField === true && !list.length) return { error: `${name} is required` }
      const meta: Row[] = []
      for (const [i, file] of list.entries()) {
        if (++files > MAX_FILES) return { error: `At most ${MAX_FILES} files` }
        if (file.size > MAX_FILE_BYTES) return { error: `${file.name} is over ${MAX_FILE_BYTES / 1024 / 1024} MB` }
        const key = `${name.replace(/[^\w-]+/g, '_')}_${i}`
        binary[key] = { data: Buffer.from(await file.arrayBuffer()).toString('base64'), mimeType: file.type || 'application/octet-stream', fileName: file.name, fileSize: file.size }
        meta.push({ filename: file.name, mimetype: file.type, size: file.size })
      }
      json[name] = meta
      continue
    }
    const values = all.map(v => (typeof v === 'string' ? v : '')).filter(v => v !== '')
    if (f.requiredField === true && !values.length) return { error: `${name} is required` }
    const many = type === 'checkbox' || (type === 'dropdown' && f.multiselect === true)
    json[name] = many ? values : (values[0] ?? '')
  }
  return { json, binary }
}

export function thanks(node: WorkflowNode, text?: string): NextResponse {
  const o = opts(node)
  const w = ((o.respondWithOptions as { values?: Row } | undefined)?.values ?? (node.type === 'core.wait' ? { formSubmittedText: o.formSubmittedText } : {})) as Row
  if (w.respondWith === 'redirect' && typeof w.redirectUrl === 'string' && /^https?:\/\//i.test(w.redirectUrl)) return NextResponse.redirect(w.redirectUrl, 303)
  const msg = text ?? (typeof w.formSubmittedText === 'string' && w.formSubmittedText ? w.formSubmittedText : 'Your response has been recorded')
  return page('Thank you', `<h1>${esc(msg)}</h1>`)
}

export async function handleForm(req: Request, segments: string[]): Promise<NextResponse> {
  const [mode, ...rest] = segments
  const test = mode === 'form-test'
  const path = rest.join('/')
  const found = await findForm(path, test)
  if (!found) return page('Form not found', `<h1>This form is not available</h1><p class="d">${test ? 'Click "Listen for test event" in the workflow editor first.' : 'The workflow behind it is not active.'}</p>`, '', 404)
  const node = found.node
  if (req.method === 'GET') return renderForm(node)
  const sub = await readSubmission(node, req)
  if ('error' in sub) return renderForm(node, sub.error)
  const data: Row = { ...sub.json, submittedAt: new Date().toISOString(), formMode: test ? 'test' : 'production', ...(Object.keys(sub.binary).length ? { __binary: sub.binary } : {}) }
  if (test) {
    await captureSample(found.workflowId, { body: data, headers: {}, nodeId: node.id })
    return thanks(node)
  }
  const r = await startRun({ workflowId: found.workflowId, subject: { type: 'none' }, source: 'webhook', startNodeId: node.id, triggerData: data })
  if ('skipped' in r) return page('Form unavailable', '<h1>The form could not be sent</h1><p class="d">Please try again later.</p>', '', 409)
  // With Form nodes after it, the person goes on to the next page (or the ending) as the run reaches it.
  if (found.graph.nodes.some(n => n.type === 'core.form' && !n.disabled)) return (await import('./form-wait')).nextScreen(r.run.id, node)
  const mode2 = String(node.config?.responseMode ?? 'onReceived')
  if (mode2 === 'onReceived') return thanks(node)
  const { answer } = await waitForAnswer(r.run.id)
  if (answer?.status === 'failed') return page('Problem', '<h1>There was a problem with your submission</h1>', '', 500)
  if (mode2 === 'responseNode' && answer?.respond) {
    const loc = answer.respond.headers.location
    if (loc && /^https?:\/\//i.test(loc)) return NextResponse.redirect(loc, 303)
    const b = answer.respond.body
    return thanks(node, typeof b === 'string' ? b : b && typeof b === 'object' ? JSON.stringify(b) : undefined)
  }
  return thanks(node)
}

export const formUrl = (path: string, test = false) => formPageUrl(cleanPath(path), test)
