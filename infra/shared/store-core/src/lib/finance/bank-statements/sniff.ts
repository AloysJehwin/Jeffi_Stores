import type { StatementFileKind } from './types'

// What a file really is, from its first bytes (an ".xls" from a bank is often HTML or tab-separated text).
export type TextFlavor = 'html' | 'spreadsheetml' | 'camt053' | 'ofx' | 'mt940' | 'delimited'

export type Sniffed =
  | { kind: 'pdf' }
  | { kind: 'workbook'; container: 'zip' | 'cfb' | 'biff' }
  | { kind: 'text'; flavor: TextFlavor; text: string }
  | { kind: 'unknown'; detail: string }

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v)

export function extensionOf(fileName: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(fileName.trim())
  return m ? m[1].toLowerCase() : ''
}

function latin1(bytes: Uint8Array): string {
  try {
    return new TextDecoder('windows-1252').decode(bytes)
  } catch {
    let s = ''
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return s
  }
}

function utf16(bytes: Uint8Array, bigEndian: boolean): string {
  if (!bigEndian) return new TextDecoder('utf-16le').decode(bytes)
  const swapped = new Uint8Array(bytes.length - (bytes.length % 2))
  for (let i = 0; i + 1 < bytes.length; i += 2) { swapped[i] = bytes[i + 1]; swapped[i + 1] = bytes[i] }
  return new TextDecoder('utf-16le').decode(swapped)
}

export function decodeText(bytes: Uint8Array): string {
  if (startsWith(bytes, [0xef, 0xbb, 0xbf])) return new TextDecoder('utf-8').decode(bytes.subarray(3))
  if (startsWith(bytes, [0xff, 0xfe])) return utf16(bytes.subarray(2), false)
  if (startsWith(bytes, [0xfe, 0xff])) return utf16(bytes.subarray(2), true)
  const probe = bytes.subarray(0, 2000)
  let oddZeros = 0, evenZeros = 0
  for (let i = 0; i < probe.length; i++) if (probe[i] === 0) i % 2 ? oddZeros++ : evenZeros++
  if (probe.length >= 4 && oddZeros > probe.length / 4 && evenZeros < probe.length / 50) return utf16(bytes, false)
  if (probe.length >= 4 && evenZeros > probe.length / 4 && oddZeros < probe.length / 50) return utf16(bytes, true)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return latin1(bytes)
  }
}

function looksBinary(text: string): boolean {
  const probe = text.slice(0, 4000)
  if (!probe) return false
  let bad = 0
  for (let i = 0; i < probe.length; i++) {
    const c = probe.charCodeAt(i)
    if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12)) bad++
  }
  return bad > probe.length * 0.02
}

export function textFlavor(text: string): TextFlavor {
  const head = text.slice(0, 6000)
  const lower = head.toLowerCase()
  if (/ofxheader\s*:|<ofx>/.test(lower)) return 'ofx'
  if (/bktocstmrstmt|camt\.05[234]/.test(lower)) return 'camt053'
  if (lower.includes('urn:schemas-microsoft-com:office:spreadsheet') && lower.includes('<workbook')) return 'spreadsheetml'
  if (/<table[\s>]/.test(lower) && /<t[dh][\s>]/.test(lower)) return 'html'
  if (/(?:^|\n|\{4:)\s*:20:/.test(head) && /(?:^|\n)\s*:25[A-Z]?:/.test(head) && /(?:^|\n)\s*:6[01][FMfm]?:/.test(text)) return 'mt940'
  return 'delimited'
}

export function sniff(bytes: Uint8Array): Sniffed {
  if (!bytes.length) return { kind: 'unknown', detail: 'empty file' }
  // The PDF header may follow up to 1 KB of junk.
  for (let i = 0; i < Math.min(1024, bytes.length - 4); i++) {
    if (bytes[i] === 0x25 && startsWith(bytes, [0x50, 0x44, 0x46, 0x2d], i + 1)) return { kind: 'pdf' }
  }
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return { kind: 'workbook', container: 'zip' }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return { kind: 'workbook', container: 'cfb' }
  if (bytes[0] === 0x09 && [0x00, 0x02, 0x04, 0x08].includes(bytes[1])) return { kind: 'workbook', container: 'biff' }
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) || startsWith(bytes, [0xff, 0xd8, 0xff]) || startsWith(bytes, [0x47, 0x49, 0x46])) {
    return { kind: 'unknown', detail: 'an image, not a statement export' }
  }
  if (startsWith(bytes, [0x1f, 0x8b]) || startsWith(bytes, [0x52, 0x61, 0x72, 0x21]) || startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf])) {
    return { kind: 'unknown', detail: 'a compressed archive' }
  }
  const text = decodeText(bytes)
  if (looksBinary(text)) return { kind: 'unknown', detail: 'not a text, spreadsheet or PDF file' }
  return { kind: 'text', flavor: textFlavor(text), text }
}

// The kind reported back: what the file is, with a bank's "Excel" that is really HTML or text still called xls.
export function fileKindOf(s: Sniffed, fileName: string): StatementFileKind {
  const ext = extensionOf(fileName)
  if (s.kind === 'pdf') return 'pdf'
  if (s.kind === 'workbook') return s.container === 'zip' ? 'xlsx' : 'xls'
  if (s.kind === 'text') {
    if (s.flavor === 'ofx' || s.flavor === 'camt053' || s.flavor === 'mt940') return s.flavor
    if (ext === 'xls' || ext === 'xlsx') return ext
    if (s.flavor === 'spreadsheetml' || s.flavor === 'html') return 'xls'
    return ext === 'txt' || ext === 'prn' || ext === 'asc' ? 'txt' : 'csv'
  }
  return 'csv'
}
