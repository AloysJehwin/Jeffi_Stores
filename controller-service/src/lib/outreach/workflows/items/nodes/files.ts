// File executors of the items engine (docs/plans/WORKFLOWS_N8N_FULL_PARITY.md). Parameter names and defaults follow n8n's.

import { gunzipSync, gzipSync } from 'node:zlib'
import ExcelJS from 'exceljs'
import { XMLParser } from 'fast-xml-parser'
import JSZip from 'jszip'
import { DateTime } from 'luxon'
import Papa from 'papaparse'
import sharp from 'sharp'
import { NodeError } from '../errors'
import type { BinaryRef, Item, ItemsContext, ItemsNodeExecutor, ItemsResult, PairedItem } from '../types'
import { clone, fieldList, getPath, isPlainObject } from '../util'

type Obj = Record<string, unknown>

const bool = (v: unknown, d = false): boolean => (v === undefined || v === null || v === '' ? d : v === true || v === 'true')
const text = (v: unknown, d = ''): string => (v === undefined || v === null ? d : String(v))
const num = (v: unknown, d: number): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return v === undefined || v === null || v === '' || Number.isNaN(n) ? d : n
}
const out = (items: Item[]): ItemsResult => ({ kind: 'output', outputs: [items] })
const allPaired = (n: number): PairedItem[] => Array.from({ length: n }, (_, item) => ({ item }))
const extOf = (name: string): string | undefined => (name.includes('.') ? name.split('.').pop()?.toLowerCase() : undefined)

const MIME: Record<string, string> = {
  txt: 'text/plain', json: 'application/json', csv: 'text/csv', html: 'text/html', htm: 'text/html', xml: 'application/xml', md: 'text/markdown', ics: 'text/calendar',
  pdf: 'application/pdf', zip: 'application/zip', gz: 'application/gzip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', tiff: 'image/tiff',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
const mimeFor = (name: string, fallback = 'application/octet-stream'): string => MIME[extOf(name) ?? ''] ?? fallback

const NODE_ENC: Record<string, BufferEncoding> = { utf8: 'utf8', 'utf-8': 'utf8', utf16le: 'utf16le', 'utf-16le': 'utf16le', latin1: 'latin1', 'iso-8859-1': 'latin1', ascii: 'ascii' }
const encodeText = (s: string, enc: string, bom: boolean): Uint8Array => new Uint8Array(Buffer.from((bom ? '\ufeff' : '') + s, NODE_ENC[enc.toLowerCase()] ?? 'utf8'))
const TD_LABEL: Record<string, string> = { utf8: 'utf-8', utf16le: 'utf-16le', latin1: 'windows-1252', 'iso-8859-1': 'windows-1252', ascii: 'utf-8' }
function decodeText(bytes: Uint8Array, enc: string): string {
  try {
    return new TextDecoder(TD_LABEL[enc.toLowerCase()] ?? enc).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

async function putFile(ctx: ItemsContext, bytes: Uint8Array, fileName: string, mimeType: string): Promise<BinaryRef> {
  return ctx.helpers.storeBinary(bytes, { mimeType, fileName, fileExtension: extOf(fileName) })
}

const cellOf = (v: unknown): unknown => (v === undefined || v === null ? '' : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : v)

function matrix(items: Item[]): { headers: string[]; rows: unknown[][] } {
  const headers: string[] = []
  for (const it of items) for (const k of Object.keys(it.json)) if (!headers.includes(k)) headers.push(k)
  return { headers, rows: items.map(it => headers.map(h => cellOf(it.json[h]))) }
}

const icsText = (s: string): string => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

function icsDate(v: unknown, allDay: boolean, label: string, itemIndex: number, plusDay = false): string {
  const dt = v instanceof Date ? DateTime.fromJSDate(v) : DateTime.fromISO(text(v))
  if (!dt.isValid) throw new NodeError(`${label} is not a valid date`, { itemIndex, description: 'Use an ISO 8601 date like 2026-12-12T10:00:00Z.' })
  if (allDay) return (plusDay ? dt.plus({ days: 1 }) : dt).toFormat('yyyyMMdd')
  return dt.toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'")
}

// ---------- Convert to File ----------
const convertToFile: ItemsNodeExecutor = {
  async run(ctx) {
    const input = ctx.inputs[0]
    const op = ctx.param<string>('operation', 0, 'csv')
    const prop = text(ctx.param('binaryPropertyName', 0, 'data'), 'data') || 'data'
    const opt = <T,>(k: string, i: number, d: T): T => ctx.param<T>(`options.${k}`, i, d) as T
    const wrap = (ref: BinaryRef, paired: PairedItem | PairedItem[]): Item => ({ json: {}, binary: { [prop]: ref }, pairedItem: paired })
    if (op === 'ods' || op === 'xls' || op === 'rtf') throw new NodeError(`Convert to ${op.toUpperCase()} is not supported here`, { description: op === 'xls' ? 'Use XLSX instead.' : 'Use CSV or XLSX instead.' })

    if (op === 'csv') {
      const { headers, rows } = matrix(input)
      const header = bool(opt('headerRow', 0, true), true)
      const csv = Papa.unparse({ fields: headers, data: rows as unknown[][] }, { delimiter: text(opt('delimiter', 0, ','), ',') || ',', header, newline: '\n' })
      const name = text(opt('fileName', 0, ''), '') || 'file.csv'
      const bytes = encodeText(csv, text(opt('encoding', 0, 'utf8'), 'utf8'), bool(opt('addBOM', 0, false)))
      return out([wrap(await putFile(ctx, bytes, name, 'text/csv'), allPaired(input.length))])
    }
    if (op === 'xlsx') {
      const { headers, rows } = matrix(input)
      const wb = new ExcelJS.Workbook()
      const ws = wb.addWorksheet(text(opt('sheetName', 0, 'Sheet'), 'Sheet') || 'Sheet')
      if (bool(opt('headerRow', 0, true), true)) ws.addRow(headers)
      for (const r of rows) ws.addRow(r)
      const buf = await wb.xlsx.writeBuffer()
      const name = text(opt('fileName', 0, ''), '') || 'spreadsheet.xlsx'
      return out([wrap(await putFile(ctx, new Uint8Array(buf as unknown as ArrayBuffer), name, MIME.xlsx), allPaired(input.length))])
    }
    if (op === 'html') {
      const { headers, rows } = matrix(input)
      const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      let t = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Converted</title></head><body><table>'
      if (bool(opt('headerRow', 0, true), true)) t += `<thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>`
      t += `<tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`
      const name = text(opt('fileName', 0, ''), '') || 'file.html'
      return out([wrap(await putFile(ctx, encodeText(t, text(opt('encoding', 0, 'utf8'), 'utf8'), false), name, 'text/html'), allPaired(input.length))])
    }
    if (op === 'toJson' && ctx.param<string>('mode', 0, 'once') !== 'each') {
      const pretty = bool(opt('format', 0, true), true)
      const s = JSON.stringify(input.map(it => it.json), null, pretty ? 2 : 0)
      const name = text(opt('fileName', 0, ''), '') || 'file.json'
      return out([wrap(await putFile(ctx, encodeText(s, text(opt('encoding', 0, 'utf8'), 'utf8'), bool(opt('addBOM', 0, false))), name, 'application/json'), allPaired(input.length))])
    }

    const result: Item[] = []
    for (const [i, item] of input.entries()) {
      const paired = { item: i }
      if (op === 'toJson') {
        const s = JSON.stringify(item.json, null, bool(opt('format', i, true), true) ? 2 : 0)
        const name = text(opt('fileName', i, ''), '') || 'file.json'
        result.push(wrap(await putFile(ctx, encodeText(s, text(opt('encoding', i, 'utf8'), 'utf8'), bool(opt('addBOM', i, false))), name, 'application/json'), paired))
      } else if (op === 'toText' || op === 'toBinary') {
        const srcName = text(ctx.param('sourceProperty', i, ''))
        if (!srcName) throw new NodeError('The input field is not set', { itemIndex: i })
        const v = getPath(item.json, srcName)
        if (v === undefined || v === null) throw new NodeError(`The item has no field "${srcName}"`, { itemIndex: i })
        const s = typeof v === 'object' ? JSON.stringify(v) : String(v)
        const enc = text(opt('encoding', i, 'utf8'), 'utf8')
        if (op === 'toText') {
          const name = text(opt('fileName', i, ''), '') || 'file.txt'
          result.push(wrap(await putFile(ctx, encodeText(s, enc, bool(opt('addBOM', i, false))), name, 'text/plain'), paired))
        } else {
          const name = text(opt('fileName', i, ''), '') || 'file'
          const bytes = bool(opt('dataIsBase64', i, true), true) ? new Uint8Array(Buffer.from(s, 'base64')) : encodeText(s, enc, false)
          result.push(wrap(await putFile(ctx, bytes, name, text(opt('mimeType', i, ''), '') || mimeFor(name)), paired))
        }
      } else if (op === 'iCal') {
        const allDay = bool(ctx.param('allDay', i, false))
        const f = (k: string) => text(ctx.param(`additionalFields.${k}`, i, ''))
        const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jeffi Stores//Workflows//EN']
        if (f('calName')) lines.push(`X-WR-CALNAME:${icsText(f('calName'))}`)
        const start = ctx.param<unknown>('start', i, undefined)
        const end = ctx.param<unknown>('end', i, undefined) || start
        const dateLine = (key: string, value: string) => (allDay ? `${key};VALUE=DATE:${value}` : `${key}:${value}`)
        lines.push('BEGIN:VEVENT', `UID:${f('uid') || `${ctx.run.id}-${i}@jeffistores.in`}`, `DTSTAMP:${DateTime.fromJSDate(ctx.now).toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'")}`)
        lines.push(dateLine('DTSTART', icsDate(start, allDay, 'Start', i)), dateLine('DTEND', icsDate(end, allDay, 'End', i, allDay)))
        lines.push(`SUMMARY:${icsText(text(ctx.param('eventTitle', i, '')))}`)
        if (f('description')) lines.push(`DESCRIPTION:${icsText(f('description'))}`)
        if (f('location')) lines.push(`LOCATION:${icsText(f('location'))}`)
        if (f('url')) lines.push(`URL:${f('url')}`)
        lines.push('END:VEVENT', 'END:VCALENDAR')
        const name = text(opt('fileName', i, ''), '') || 'event.ics'
        result.push(wrap(await putFile(ctx, encodeText(lines.join('\r\n') + '\r\n', 'utf8', false), name, 'text/calendar'), paired))
      } else throw new NodeError(`Unknown operation "${op}"`, { itemIndex: i })
    }
    return out(result)
  },
}

// ---------- Extract from File ----------
function parseIcs(src: string): Obj {
  const lines = src.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter(Boolean)
  const root: Obj = {}
  const stack: { type: string; node: Obj }[] = [{ type: 'ROOT', node: root }]
  const unesc = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1')
  const toIso = (s: string): string => {
    if (!/^\d{8}(T\d{6}Z?)?$/.test(s)) return s
    const dt = s.length === 8 ? DateTime.fromFormat(s, 'yyyyMMdd', { zone: 'utc' }) : DateTime.fromFormat(s.replace('Z', ''), "yyyyMMdd'T'HHmmss", { zone: s.endsWith('Z') ? 'utc' : undefined })
    return dt.isValid ? (dt.toISO() ?? s) : s
  }
  for (const line of lines) {
    const idx = line.indexOf(':')
    if (idx < 0) continue
    const name = line.slice(0, idx).split(';')[0].toUpperCase()
    const val = line.slice(idx + 1)
    if (name === 'BEGIN') stack.push({ type: val.toUpperCase(), node: {} })
    else if (name === 'END') {
      const done = stack.pop()
      if (!done || !stack.length) continue
      const parent = stack[stack.length - 1].node
      if (done.type === 'VCALENDAR') Object.assign(parent, done.node)
      else {
        const key = `${done.type.replace(/^V/, '').toLowerCase()}s`
        ;((parent[key] ??= []) as Obj[]).push(done.node)
      }
    } else stack[stack.length - 1].node[name.toLowerCase()] = /^(DTSTART|DTEND|DTSTAMP|CREATED|LAST-MODIFIED)$/.test(name) ? toIso(val) : unesc(val)
  }
  return root
}

const colNum = (s: string): number => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
const colName = (n: number): string => {
  let s = ''
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s
  return s
}
function parseRange(range: string, rows: number, cols: number): { r1: number; c1: number; r2: number; c2: number } | null {
  const m = /^([A-Za-z]+)(\d+)(?::([A-Za-z]+)(\d+))?$/.exec(range.trim())
  if (!m) return null
  return { c1: colNum(m[1]), r1: Number(m[2]), c2: m[3] ? colNum(m[3]) : cols, r2: m[4] ? Number(m[4]) : rows }
}

function cellValue(v: unknown, raw: boolean): unknown {
  if (raw) return v ?? null
  if (v === null || v === undefined) return null
  if (v instanceof Date) return v.toISOString()
  if (isPlainObject(v)) {
    if ('result' in v) return cellValue(v.result, false)
    if (Array.isArray(v.richText)) return (v.richText as { text: string }[]).map(t => t.text).join('')
    if ('text' in v) return cellValue(v.text, false)
    if ('error' in v) return text(v.error)
    return JSON.stringify(v)
  }
  return v
}

// pdfjs 6 calls Promise.withResolvers (Node 22+); the app images run Node 20.
function ensureWithResolvers() {
  const P = Promise as PromiseConstructor & { withResolvers?: unknown }
  if (typeof P.withResolvers === 'function') return
  P.withResolvers = function <T>() {
    let resolve!: (value: T | PromiseLike<T>) => void
    let reject!: (reason?: unknown) => void
    const promise = new Promise<T>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }
}

async function readPdf(bytes: Uint8Array, password: string, maxPages: number): Promise<{ pages: string[]; info: unknown }> {
  ensureWithResolvers()
  let lib: any
  try {
    const spec = 'pdfjs-dist/legacy/build/pdf.mjs'
    lib = await import(/* webpackIgnore: true */ spec)
  } catch {
    throw new NodeError('PDF extraction is not available')
  }
  const doc = await lib.getDocument({ data: new Uint8Array(bytes), password: password || undefined, useSystemFonts: true, isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise
  const total: number = doc.numPages
  const pages: string[] = []
  for (let p = 1; p <= (maxPages > 0 ? Math.min(total, maxPages) : total); p++) {
    const content = await (await doc.getPage(p)).getTextContent()
    pages.push(content.items.map((it: { str?: string; hasEOL?: boolean }) => (it.str ?? '') + (it.hasEOL ? '\n' : '')).join(''))
  }
  const meta = await doc.getMetadata().catch(() => null)
  await doc.destroy?.()
  return { pages, info: meta?.info ?? {} }
}

const extractFromFile: ItemsNodeExecutor = {
  async run(ctx) {
    const op = ctx.param<string>('operation', 0, 'csv')
    const result: Item[] = []
    for (const [i, item] of ctx.inputs[0].entries()) {
      const prop = text(ctx.param('binaryPropertyName', i, 'data'), 'data') || 'data'
      const ref = item.binary?.[prop]
      if (!ref) throw new NodeError(`The item has no binary field "${prop}"`, { itemIndex: i, description: 'Set "Input Binary Field" to the field that holds the file.' })
      const o = <T,>(k: string, d: T): T => ctx.param<T>(`options.${k}`, i, d) as T
      const dest = text(ctx.param('destinationKey', i, 'data'), 'data') || 'data'
      const keep = text(o('keepSource', 'none'), 'none')
      const make = (json: Obj): Item => {
        const it: Item = { json: keep === 'json' || keep === 'both' ? { ...clone(item.json), ...json } : json, pairedItem: { item: i } }
        if ((keep === 'binary' || keep === 'both') && item.binary) it.binary = item.binary
        return it
      }
      const bytes = await ctx.helpers.readBinary(ref)
      const enc = text(o('encoding', 'utf8'), 'utf8')

      if (op === 'binaryToPropery') result.push(make({ [dest]: Buffer.from(bytes).toString('base64') }))
      else if (op === 'text' || op === 'html') result.push(make({ [dest]: decodeText(bytes, enc) }))
      else if (op === 'fromJson') {
        try {
          result.push(make({ [dest]: JSON.parse(decodeText(bytes, enc)) }))
        } catch {
          throw new NodeError('The file is not valid JSON', { itemIndex: i })
        }
      } else if (op === 'fromIcs') result.push(make({ [dest]: parseIcs(decodeText(bytes, enc)) }))
      else if (op === 'xml') {
        try {
          result.push(make({ [dest]: new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', textNodeName: '_', parseTagValue: false, parseAttributeValue: false, ignoreDeclaration: true }).parse(decodeText(bytes, enc)) }))
        } catch (e) {
          throw new NodeError(`The XML could not be read: ${(e as Error).message}`, { itemIndex: i })
        }
      } else if (op === 'csv') {
        const fromLine = Math.max(0, Math.floor(num(o('fromLine', 0), 0)))
        let src = decodeText(bytes, enc)
        if (fromLine) src = src.split(/\r?\n/).slice(fromLine).join('\n')
        const delim = text(o('delimiter', ','), ',')
        const parsed = Papa.parse<string[]>(src, { delimiter: delim === '' ? undefined : delim, skipEmptyLines: true })
        let rows = parsed.data
        const useHeader = bool(o('headerRow', true), true)
        const head = useHeader ? (rows.shift() ?? []).map((h, k) => (text(h) === '' ? String(k) : text(h))) : []
        const max = Math.floor(num(o('maxRowCount', -1), -1))
        if (max >= 0) rows = rows.slice(0, max)
        for (const r of rows) {
          const json: Obj = {}
          r.forEach((v, k) => (json[useHeader ? (head[k] ?? String(k)) : String(k)] = v))
          result.push(make(json))
        }
      } else if (op === 'xlsx') {
        const wb = new ExcelJS.Workbook()
        try {
          await wb.xlsx.load(Buffer.from(bytes) as never)
        } catch (e) {
          throw new NodeError(`The file is not a valid XLSX: ${(e as Error).message}`, { itemIndex: i })
        }
        const sheetName = text(o('sheetName', ''))
        const ws = sheetName ? wb.getWorksheet(sheetName) : wb.worksheets[0]
        if (!ws) throw new NodeError(sheetName ? `The sheet "${sheetName}" was not found` : 'The workbook has no sheets', { itemIndex: i })
        const range = text(o('range', '')) ? parseRange(text(o('range', '')), ws.rowCount, ws.columnCount) : null
        const { r1, c1, r2, c2 } = range ?? { r1: 1, c1: 1, r2: ws.rowCount, c2: ws.columnCount }
        const raw = bool(o('rawData', false))
        const asString = bool(o('readAsString', false))
        const empties = bool(o('includeEmptyCells', false))
        const useHeader = bool(o('headerRow', true), true)
        const max = Math.floor(num(o('maxRowCount', -1), -1))
        const read = (r: number, c: number): unknown => {
          const cell = ws.getCell(r, c)
          if (asString) return cell.text ?? ''
          return cellValue(cell.value, raw)
        }
        const head: string[] = []
        if (useHeader) for (let c = c1; c <= c2; c++) head.push(text(read(r1, c)) || colName(c))
        let count = 0
        for (let r = useHeader ? r1 + 1 : r1; r <= r2; r++) {
          if (max >= 0 && count >= max) break
          const json: Obj = {}
          let any = false
          for (let c = c1; c <= c2; c++) {
            const v = read(r, c)
            const empty = v === null || v === undefined || v === ''
            if (!empty) any = true
            if (empty && !empties) continue
            json[useHeader ? head[c - c1] : colName(c)] = empty ? '' : v
          }
          if (!any) continue
          count++
          result.push(make(json))
        }
      } else if (op === 'pdf') {
        const { pages, info } = await readPdf(bytes, text(o('password', '')), Math.floor(num(o('maxPages', 0), 0)))
        if (bool(o('joinPages', true), true)) result.push(make({ numpages: pages.length, info: info as Obj, text: pages.join('\n\n') }))
        else pages.forEach((t, p) => result.push(make({ page: p + 1, numpages: pages.length, text: t })))
      } else if (op === 'ods' || op === 'xls' || op === 'rtf') throw new NodeError(`Extract from ${op.toUpperCase()} is not supported here`, { itemIndex: i, description: op === 'rtf' ? 'Convert the file to text first.' : 'Save the file as XLSX or CSV.' })
      else throw new NodeError(`Unknown operation "${op}"`, { itemIndex: i })
    }
    return out(result)
  },
}

// ---------- Compression ----------
const compression: ItemsNodeExecutor = {
  async run(ctx) {
    const op = ctx.param<string>('operation', 0, 'decompress')
    const result: Item[] = []
    for (const [i, item] of ctx.inputs[0].entries()) {
      const props = fieldList(ctx.param('binaryPropertyName', i, 'data'))
      if (!props.length) throw new NodeError('No input binary field is set', { itemIndex: i })
      const refs = props.map(p => {
        const ref = item.binary?.[p]
        if (!ref) throw new NodeError(`The item has no binary field "${p}"`, { itemIndex: i })
        return { prop: p, ref }
      })
      const binary: Record<string, BinaryRef> = {}
      if (op === 'compress') {
        const format = ctx.param<string>('outputFormat', i, 'zip')
        const outProp = text(ctx.param('binaryPropertyOutput', i, 'data'), 'data') || 'data'
        const given = text(ctx.param('fileName', i, ''))
        if (format === 'zip') {
          const zip = new JSZip()
          for (const { prop, ref } of refs) zip.file(ref.fileName || prop, await ctx.helpers.readBinary(ref))
          const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
          binary[outProp] = await putFile(ctx, bytes, given || 'archive.zip', 'application/zip')
        } else {
          for (const [k, { prop, ref }] of refs.entries()) {
            const bytes = new Uint8Array(gzipSync(await ctx.helpers.readBinary(ref)))
            const base = refs.length === 1 && given ? given : `${ref.fileName || prop}.gz`
            binary[refs.length === 1 ? outProp : `${outProp}_${k}`] = await putFile(ctx, bytes, base.endsWith('.gz') ? base : `${base}.gz`, 'application/gzip')
          }
        }
      } else {
        const prefix = text(ctx.param('outputPrefix', i, 'file_'), 'file_')
        let n = 0
        for (const { ref } of refs) {
          const bytes = await ctx.helpers.readBinary(ref)
          if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
            const zip = await JSZip.loadAsync(bytes)
            for (const entry of Object.values(zip.files)) {
              if (entry.dir) continue
              binary[`${prefix}${n++}`] = await putFile(ctx, await entry.async('uint8array'), entry.name, mimeFor(entry.name))
            }
          } else if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
            const name = (ref.fileName ?? 'file').replace(/\.(gz|gzip)$/i, '') || 'file'
            let data: Uint8Array
            try {
              data = new Uint8Array(gunzipSync(bytes))
            } catch (e) {
              throw new NodeError(`The gzip file could not be read: ${(e as Error).message}`, { itemIndex: i })
            }
            binary[`${prefix}${n++}`] = await putFile(ctx, data, name, mimeFor(name))
          } else throw new NodeError('The file is not a zip or gzip archive', { itemIndex: i })
        }
      }
      result.push({ json: clone(item.json), binary, pairedItem: { item: i } })
    }
    return out(result)
  },
}

// ---------- Edit Image ----------
const hexRgb = (c: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})/i.exec(c.trim())
  if (!m) return [255, 0, 0]
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

type Get = (k: string, d: unknown) => unknown

async function imageStep(op: string, get: Get, buf: Buffer, itemIndex: number): Promise<Buffer> {
  const meta = await sharp(buf).metadata()
  const w = meta.width ?? 0
  const h = meta.height ?? 0
  const int = (k: string, d: number) => Math.round(num(get(k, d), d))
  switch (op) {
    case 'blur':
      return sharp(buf).blur(Math.max(0.3, num(get('sigma', 2), 2) || num(get('blur', 5), 5) / 2)).toBuffer()
    case 'border': {
      const bw = int('borderWidth', 10)
      const bh = int('borderHeight', 10)
      return sharp(buf).extend({ top: bh, bottom: bh, left: bw, right: bw, background: text(get('borderColor', '#000000'), '#000000') }).toBuffer()
    }
    case 'crop': {
      const x = Math.max(0, int('positionX', 0))
      const y = Math.max(0, int('positionY', 0))
      const cw = Math.min(int('width', 100), w - x)
      const ch = Math.min(int('height', 100), h - y)
      if (cw <= 0 || ch <= 0) throw new NodeError('The crop area is outside the image', { itemIndex, description: `The image is ${w} by ${h} pixels.` })
      return sharp(buf).extract({ left: x, top: y, width: cw, height: ch }).toBuffer()
    }
    case 'resize': {
      let tw = int('width', 100)
      let th = int('height', 100)
      const option = text(get('resizeOption', 'maximumArea'), 'maximumArea')
      if (option === 'percent') {
        tw = Math.max(1, Math.round((w * tw) / 100))
        th = Math.max(1, Math.round((h * th) / 100))
        return sharp(buf).resize({ width: tw, height: th, fit: 'fill' }).toBuffer()
      }
      if (option === 'ignoreAspectRatio') return sharp(buf).resize({ width: tw, height: th, fit: 'fill' }).toBuffer()
      if (option === 'minimumArea') return sharp(buf).resize({ width: tw, height: th, fit: 'outside' }).toBuffer()
      if (option === 'onlyIfLarger') return sharp(buf).resize({ width: tw, height: th, fit: 'inside', withoutEnlargement: true }).toBuffer()
      if (option === 'onlyIfSmaller') return w < tw || h < th ? sharp(buf).resize({ width: tw, height: th, fit: 'inside' }).toBuffer() : buf
      return sharp(buf).resize({ width: tw, height: th, fit: 'inside' }).toBuffer()
    }
    case 'rotate':
      return sharp(buf).rotate(num(get('rotate', 0), 0), { background: text(get('backgroundColor', '#ffffffff'), '#ffffffff') }).toBuffer()
    case 'transparent': {
      const [r, g, b] = hexRgb(text(get('color', '#ff0000'), '#ff0000'))
      const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      for (let p = 0; p < data.length; p += 4) if (data[p] === r && data[p + 1] === g && data[p + 2] === b) data[p + 3] = 0
      return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()
    }
    default:
      throw new NodeError(`Unknown image operation "${op}"`, { itemIndex })
  }
}

const editImage: ItemsNodeExecutor = {
  async run(ctx) {
    const op = ctx.param<string>('operation', 0, 'resize')
    const result: Item[] = []
    for (const [i, item] of ctx.inputs[0].entries()) {
      const prop = text(ctx.param('dataPropertyName', i, 'data'), 'data') || 'data'
      const get: Get = (k, d) => ctx.param(k, i, d)
      let buf: Buffer
      let srcName: string | undefined
      try {
        if (op === 'create') {
          const width = Math.round(num(get('width', 50), 50))
          const height = Math.round(num(get('height', 50), 50))
          buf = await sharp({ create: { width, height, channels: 4, background: text(get('backgroundColor', '#ffffff00'), '#ffffff00') } }).png().toBuffer()
        } else {
          const ref = item.binary?.[prop]
          if (!ref) throw new NodeError(`The item has no binary field "${prop}"`, { itemIndex: i, description: 'Set "Property Name" to the field that holds the image.' })
          srcName = ref.fileName
          buf = Buffer.from(await ctx.helpers.readBinary(ref))
          if (op === 'information') {
            const m = await sharp(buf).metadata()
            result.push({ json: { format: m.format, width: m.width, height: m.height, size: { width: m.width, height: m.height }, fileSize: buf.length, space: m.space, channels: m.channels, depth: m.depth, density: m.density, hasAlpha: m.hasAlpha, orientation: m.orientation }, binary: item.binary, pairedItem: { item: i } })
            continue
          }
          if (op === 'multiStep') {
            const steps = ctx.param<unknown>('operations.operations', i, [])
            if (!Array.isArray(steps) || !steps.length) throw new NodeError('No steps are set', { itemIndex: i, description: 'Add a step under "Operations".' })
            for (const s of steps as Obj[]) buf = await imageStep(text(s.operation), (k, d) => (s[k] === undefined ? d : s[k]), buf, i)
          } else buf = await imageStep(op, get, buf, i)
        }
        const meta = await sharp(buf).metadata()
        const format = text(ctx.param('options.format', i, ''), '') || meta.format || 'png'
        if (format === 'bmp') throw new NodeError('BMP output is not supported', { itemIndex: i, description: 'Choose PNG, JPEG, GIF, TIFF or WebP.' })
        const quality = Math.round(num(ctx.param('options.quality', i, 100), 100))
        buf = await sharp(buf).toFormat(format as 'png', { quality }).toBuffer()
        const dest = text(ctx.param('options.destinationKey', i, ''), '') || prop
        const ext = format === 'jpeg' ? 'jpg' : format
        const given = text(ctx.param('options.fileName', i, ''), '')
        const fileName = given || (srcName ? srcName.replace(/\.[^.]+$/, '') + `.${ext}` : `image.${ext}`)
        const ref = await ctx.helpers.storeBinary(new Uint8Array(buf), { mimeType: `image/${format}`, fileName, fileExtension: ext })
        result.push({ json: clone(item.json), binary: { ...(item.binary ?? {}), [dest]: ref }, pairedItem: { item: i } })
      } catch (e) {
        if (e instanceof NodeError) throw e
        throw new NodeError(`The image could not be edited: ${(e as Error).message}`, { itemIndex: i })
      }
    }
    return out(result)
  },
}

export const FILE_EXECUTORS: Record<string, ItemsNodeExecutor> = {
  'core.convertToFile': convertToFile,
  'core.extractFromFile': extractFromFile,
  'core.compression': compression,
  'core.editImage': editImage,
}
