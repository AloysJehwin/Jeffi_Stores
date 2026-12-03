// Client-safe Code 128 and QR encoding, shared by the label PDFs and their on-screen preview.
import QRCode from 'qrcode'

// Bar/space widths of symbol values 0–106 (103–105 start A/B/C, 106 stop).
const C128 = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 ' +
  '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 ' +
  '232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 ' +
  '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 ' +
  '111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 ' +
  '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'
).split(' ')

const CODE_C = 99
const CODE_B = 100
const START_B = 104
const START_C = 105
const STOP = 106

/** Symbol values for `text` (subsets B and C), or null when it holds characters outside printable ASCII. */
export function code128Symbols(text: string): number[] | null {
  if (!text || !/^[\x20-\x7e]+$/.test(text)) return null
  const digitsFrom = (i: number) => /^\d*/.exec(text.slice(i))![0].length
  const lead = digitsFrom(0)
  let inC = lead >= 4 || (lead === 2 && text.length === 2)
  const out = [inC ? START_C : START_B]
  let i = 0
  while (i < text.length) {
    const run = digitsFrom(i)
    if (inC) {
      if (run >= 2) {
        out.push(Number(text.slice(i, i + 2)))
        i += 2
      } else {
        out.push(CODE_B)
        inC = false
      }
    } else if (run >= 6 || (run >= 4 && i + run === text.length)) {
      if (run % 2) out.push(text.charCodeAt(i++) - 32)
      out.push(CODE_C)
      inC = true
    } else {
      out.push(text.charCodeAt(i++) - 32)
    }
  }
  const check = out.reduce((sum, v, k) => sum + v * (k || 1), 0) % 103
  return [...out, check, STOP]
}

/** Alternating bar/space widths in modules, starting with a bar; quiet zones not included. */
export function code128Widths(text: string): number[] | null {
  const symbols = code128Symbols(text)
  return symbols && symbols.flatMap(v => Array.from(C128[v], Number))
}

export type Ecc = 'L' | 'M'

export interface QrMatrix {
  modules: number
  version: number
  ecc: Ecc
  dark: (col: number, row: number) => boolean
}

export function qrMatrix(text: string, ecc: Ecc): QrMatrix | null {
  try {
    const { modules, version } = QRCode.create(text, { errorCorrectionLevel: ecc })
    const n = modules.size
    return { modules: n, version, ecc, dark: (col, row) => !!modules.data[row * n + col] }
  } catch {
    return null
  }
}
