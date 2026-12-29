// Client-safe label size specs. Kept separate from label-pdf.ts (which requires
// pdfkit/qrcode/bwip-js via eval('require') and is server-only) so client
// components can import the size list without pulling the PDF toolchain into the
// browser bundle. label-pdf.ts re-exports these — one source of truth.

// The keys of '30x50' and '40x60' are height×width; both print landscape.
export type LabelSize = '30x20' | '30x50' | '40x60' | '50x50' | '80x20' | 'shelf-card'

export interface LabelSpec {
  size: LabelSize
  widthPt: number
  heightPt: number
  label: string
  widthMm: number
  heightMm: number
}

// Points per millimetre (PDF user-space units).
export const MM = 2.8346

export const LABEL_SIZES: LabelSpec[] = [
  { size: '30x20', widthMm: 30, heightMm: 20, widthPt: 30 * MM, heightPt: 20 * MM, label: '30×20 mm' },
  { size: '30x50', widthMm: 50, heightMm: 30, widthPt: 50 * MM, heightPt: 30 * MM, label: '50×30 mm' },
  { size: '40x60', widthMm: 60, heightMm: 40, widthPt: 60 * MM, heightPt: 40 * MM, label: '60×40 mm' },
  { size: '50x50', widthMm: 50, heightMm: 50, widthPt: 50 * MM, heightPt: 50 * MM, label: '50×50 mm' },
  { size: '80x20', widthMm: 80, heightMm: 20, widthPt: 80 * MM, heightPt: 20 * MM, label: '80×20 mm (Cable)' },
  {
    size: 'shelf-card',
    widthMm: 100,
    heightMm: 70,
    widthPt: 100 * MM,
    heightPt: 70 * MM,
    label: '100×70 mm (Shelf Card)',
  },
]

export function findLabelSpec(size: string | null | undefined): LabelSpec | undefined {
  return LABEL_SIZES.find(s => s.size === size)
}

/** Pre-cut A4 label stock each size prints on in sheet mode. Millimetres. */
export interface SheetStock {
  name: string
  labelW: number
  labelH: number
  cols: number
  rows: number
  left: number
  top: number
  pitchX: number
  pitchY: number
  /** Safe margin inside a label, where the stock runs to the paper edge. */
  pad?: number
  /** Plain paper: print the lines to cut along. */
  cutGuides?: boolean
}

export const SHEET_STOCK: Record<LabelSize, SheetStock> = {
  '30x20': {
    name: '65 per A4, 38.1×21.2 mm (Avery L7651)',
    labelW: 38.1,
    labelH: 21.2,
    cols: 5,
    rows: 13,
    left: 4.75,
    top: 10.7,
    pitchX: 40.6,
    pitchY: 21.2,
  },
  '30x50': {
    name: '40 per A4, 52.5×29.7 mm',
    labelW: 52.5,
    labelH: 29.7,
    cols: 4,
    rows: 10,
    left: 0,
    top: 0,
    pitchX: 52.5,
    pitchY: 29.7,
    pad: 3.5,
  },
  '40x60': {
    name: '21 per A4, 63.5×38.1 mm (Avery L7160)',
    labelW: 63.5,
    labelH: 38.1,
    cols: 3,
    rows: 7,
    left: 7.25,
    top: 15.15,
    pitchX: 66,
    pitchY: 38.1,
  },
  '50x50': {
    name: '12 per A4, 63.5×72 mm (Avery L7164)',
    labelW: 63.5,
    labelH: 72,
    cols: 3,
    rows: 4,
    left: 7.25,
    top: 4.5,
    pitchX: 66,
    pitchY: 72,
    pad: 3,
  },
  '80x20': {
    name: '24 per plain A4, 80×20 mm, cut along the lines',
    labelW: 80,
    labelH: 20,
    cols: 2,
    rows: 12,
    left: 22.5,
    top: 12,
    pitchX: 85,
    pitchY: 23,
    cutGuides: true,
  },
  'shelf-card': {
    name: '8 per A4, 99.1×67.7 mm (Avery L7165)',
    labelW: 99.1,
    labelH: 67.7,
    cols: 2,
    rows: 4,
    left: 4.65,
    top: 13.1,
    pitchX: 101.6,
    pitchY: 67.7,
  },
}
