import { Document, Page, View, Text, Image } from '@react-pdf/renderer'
import type { ReactNode } from 'react'
import type { DocModel, LineView, PartyView } from './model.js'
import { FONT_PAIRINGS } from './fonts.js'
import type { FontKey } from './model.js'

// Design-agnostic building blocks. A design chooses a Theme and arranges these (plus its own header).

export interface Theme {
  accent: string
  ink: string
  muted: string
  rule: string
  soft: string // light tint of the accent
  head: string | string[]
  body: string | string[]
  mono: string | string[]
  /** Not an English document: no letter tracking, which pulls Indian scripts apart. */
  local?: boolean
}

const hex = (h: string) => {
  const s = h.replace('#', '')
  const v = s.length === 3 ? s.split('').map(c => c + c).join('') : s
  return [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16))
}
/** Mix a colour with white: t=0 → colour, t=1 → white. */
export const tint = (h: string, t: number) => '#' + hex(h).map(c => Math.round(c + (255 - c) * t).toString(16).padStart(2, '0')).join('')
/** Readable text colour on a background. */
export const onColor = (h: string) => {
  const [r, g, b] = hex(h)
  return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '#111111' : '#ffffff'
}

export function theme(accent: string, font: FontKey, over: Partial<Theme> = {}, scripts: string[] = []): Theme {
  const p = FONT_PAIRINGS[font] ?? FONT_PAIRINGS.modern
  const face = (family: string) => (scripts.length ? [family, ...scripts] : family)
  return { accent, ink: '#16181d', muted: '#6b7280', rule: '#e5e7eb', soft: tint(accent, 0.9), head: face(p.head), body: face(p.body), mono: face(p.mono), ...over }
}

/** Letter spacing for a label: none outside English. */
export const track = (t: Theme, spacing: number) => (t.local ? 0 : spacing)

export const A4 = 'A4' as const
export const LABEL_SIZE: [number, number] = [288, 432] // 4 × 6 in

export function Doc({ m, children }: { m: DocModel; children: ReactNode }) {
  return <Document title={`${m.title} ${m.number}`} author={m.seller.name} creator="Jeffi Commerce" producer="Jeffi Commerce">{children}</Document>
}

// `plate`: a light backing so any logo stays legible on a coloured header.
export function Logo({ m, height = 34, fallback, plate }: { m: DocModel; height?: number; fallback?: ReactNode; plate?: boolean }) {
  const img = m.logo ? <Image src={{ data: m.logo, format: 'png' }} style={{ height, objectFit: 'contain', maxWidth: height * 4 }} /> : null
  if (img && plate) return <View style={{ backgroundColor: '#ffffff', borderRadius: 4, padding: 5, alignSelf: 'flex-start' }}>{img}</View>
  if (img) return img
  return <>{fallback ?? null}</>
}

export function PartyBlock({ label, p, t, align = 'left', size = 9 }: { label: string; p?: PartyView; t: Theme; align?: 'left' | 'right'; size?: number }) {
  if (!p) return null
  return (
    <View style={{ textAlign: align }}>
      <Text style={{ fontFamily: t.body, fontSize: 7, letterSpacing: track(t, 1.2), color: t.muted, textTransform: 'uppercase', marginBottom: 4 }}>{label}</Text>
      <Text style={{ fontFamily: t.body, fontWeight: 700, fontSize: size + 1.5, color: t.ink, marginBottom: 2 }}>{p.name}</Text>
      {p.lines.map((l, i) => <Text key={i} style={{ fontFamily: t.body, fontSize: size, color: t.muted, lineHeight: 1.45 }}>{l}</Text>)}
      {p.gstin && <Text style={{ fontFamily: t.mono, fontSize: size - 0.5, color: t.ink, marginTop: 3 }}>GSTIN {p.gstin}</Text>}
    </View>
  )
}

export function MetaRow({ label, value, t, align = 'left' }: { label: string; value?: string; t: Theme; align?: 'left' | 'right' }) {
  if (!value) return null
  return (
    <View style={{ flexDirection: 'row', justifyContent: align === 'right' ? 'flex-end' : 'flex-start', marginBottom: 2 }}>
      <Text style={{ fontFamily: t.body, fontSize: 8, color: t.muted, width: t.local ? 74 : 62, textAlign: align === 'right' ? 'right' : 'left', marginRight: 6 }}>{label}</Text>
      <Text style={{ fontFamily: t.body, fontSize: 8.5, color: t.ink, fontWeight: 600 }}>{value}</Text>
    </View>
  )
}

/** Number / date / due / reference block. */
export function Meta({ m, t, align = 'left' }: { m: DocModel; t: Theme; align?: 'left' | 'right' }) {
  const tr = m.text.t
  return (
    <View>
      <MetaRow label={tr('design.number')} value={m.number} t={t} align={align} />
      <MetaRow label={tr('design.date')} value={m.date} t={t} align={align} />
      {m.due && <MetaRow label={m.due.label} value={m.due.date} t={t} align={align} />}
      <MetaRow label={tr('design.reference')} value={m.reference} t={t} align={align} />
    </View>
  )
}

type Col = { key: string; label: string; w: number; align: 'left' | 'right' | 'center'; get: (l: LineView, i: number) => string }

export function columns(m: DocModel): Col[] {
  const tr = m.text.t
  const { money } = m
  const idx: Col = { key: 'i', label: '#', w: 0.05, align: 'left', get: (_l, i) => String(i + 1) }
  const desc = (w: number): Col => ({ key: 'd', label: tr('design.item'), w, align: 'left', get: l => l.description })
  const qty: Col = { key: 'q', label: tr('design.qty'), w: 0.08, align: 'right', get: l => `${m.qty(l.quantity)}${l.unit ? ' ' + l.unit : ''}` }
  // HSN is a GST code: only Indian GST documents print it, and the description takes its width elsewhere.
  const hsn = (w: number): Col[] => (m.gst ? [{ key: 'h', label: 'HSN', w, align: 'left', get: l => l.hsn ?? '—' }] : [])
  if (!m.showPrices) {
    return [idx, desc(m.gst ? 0.55 : 0.69), ...hsn(0.14), { ...qty, w: 0.14 },
      { key: 'c', label: tr('design.packed'), w: 0.12, align: 'center', get: () => '' }]
  }
  // A Disc. column only when some line is discounted (its own discount plus its share of the document's).
  const disc = m.lines.some(l => l.discount > 0)
  const discCol: Col = { key: 'x', label: tr('design.discShort'), w: 0.1, align: 'right', get: l => (l.discount > 0 ? `−${money(l.discount)}` : '—') }
  return [idx, desc((m.showTax ? 0.33 : 0.5) + (m.gst ? 0 : 0.1) - (disc ? 0.1 : 0)), ...hsn(0.1), qty,
    { key: 'r', label: tr('design.rate'), w: 0.12, align: 'right', get: l => money(l.rate) },
    ...(disc ? [discCol] : []),
    ...(m.showTax ? [{ key: 'g', label: 'GST', w: 0.08, align: 'right', get: (l: LineView) => `${l.gstRate}%` } as Col,
      { key: 't', label: tr('design.taxable'), w: 0.12, align: 'right', get: (l: LineView) => money(l.taxable) } as Col] : []),
    { key: 'a', label: tr('design.amount'), w: 0.12, align: 'right', get: l => money(l.total) }]
}

export type TableStyle = 'lined' | 'boxed' | 'striped' | 'plain' | 'band'

export function ItemsTable({ m, t, variant = 'lined', size = 8.5, headBg, headColor }: {
  m: DocModel; t: Theme; variant?: TableStyle; size?: number; headBg?: string; headColor?: string
}) {
  const cols = columns(m)
  const boxed = variant === 'boxed'
  const cell = (c: Col, last: boolean) => ({
    width: `${c.w * 100}%`, textAlign: c.align, paddingVertical: 5, paddingHorizontal: 5,
    ...(boxed && !last ? { borderRightWidth: 0.6, borderRightColor: t.rule } : {}),
  })
  const bg = headBg ?? (variant === 'band' ? t.accent : variant === 'plain' ? 'transparent' : t.soft)
  const fg = headColor ?? (variant === 'band' ? onColor(t.accent) : t.ink)
  return (
    <View style={{ marginTop: 14, ...(boxed ? { borderWidth: 0.6, borderColor: t.rule } : {}) }}>
      <View fixed style={{ flexDirection: 'row', backgroundColor: bg, ...(variant === 'plain' ? { borderBottomWidth: 1.2, borderBottomColor: t.ink } : {}), ...(variant === 'band' ? { borderRadius: 3 } : {}) }}>
        {cols.map((c, i) => (
          <Text key={c.key} style={{ ...cell(c, i === cols.length - 1), fontFamily: t.body, fontWeight: 700, fontSize: size - 1.5, letterSpacing: track(t, 0.6), color: fg, textTransform: 'uppercase' }}>{c.label}</Text>
        ))}
      </View>
      {m.lines.map((l, r) => (
        <View key={r} wrap={false} style={{
          flexDirection: 'row',
          backgroundColor: variant === 'striped' && r % 2 === 1 ? tint(t.accent, 0.95) : 'transparent',
          ...(variant !== 'striped' ? { borderBottomWidth: 0.6, borderBottomColor: t.rule } : {}),
        }}>
          {cols.map((c, i) => c.key === 'c' ? (
            <View key={c.key} style={{ ...cell(c, i === cols.length - 1), alignItems: 'center' }}><View style={{ width: 9, height: 9, borderWidth: 0.9, borderColor: t.ink, borderRadius: 1.5 }} /></View>
          ) : (
            <Text key={c.key} style={{ ...cell(c, i === cols.length - 1), fontFamily: c.key === 'h' ? t.mono : t.body, fontSize: c.key === 'h' ? size - 1 : size, color: t.ink, fontWeight: c.key === 'a' ? 600 : 400 }}>{c.get(l, r)}</Text>
          ))}
        </View>
      ))}
    </View>
  )
}

function TotalRow({ label, value, t, strong, color }: { label: string; value: string; t: Theme; strong?: boolean; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: strong ? 6 : 2.5 }}>
      <Text style={{ fontFamily: t.body, fontSize: strong ? 10 : 8.5, color: color ?? (strong ? t.ink : t.muted), fontWeight: strong ? 700 : 400 }}>{label}</Text>
      <Text style={{ fontFamily: t.body, fontSize: strong ? 12 : 8.5, color: color ?? t.ink, fontWeight: strong ? 700 : 600 }}>{value}</Text>
    </View>
  )
}

export function TotalsBlock({ m, t, variant = 'lined', width = 220 }: { m: DocModel; t: Theme; variant?: 'lined' | 'card' | 'band' | 'boxed'; width?: number }) {
  if (!m.showPrices) return null
  const x = m.totals
  const tr = m.text.t
  const { money } = m
  const grand = variant === 'band'
  return (
    <View wrap={false} style={{
      width, marginTop: 12, marginLeft: 'auto',
      ...(variant === 'card' ? { backgroundColor: t.soft, borderRadius: 8, padding: 12 } : {}),
      ...(variant === 'boxed' ? { borderWidth: 0.8, borderColor: t.rule, padding: 8 } : {}),
    }}>
      <TotalRow label={tr('design.subtotal')} value={money(x.subtotal)} t={t} />
      {x.line_discount > 0 && <TotalRow label={x.doc_discount > 0 ? tr('design.itemDiscounts') : tr('design.discount')} value={`− ${money(x.line_discount)}`} t={t} />}
      {x.doc_discount > 0 && <TotalRow label={x.doc_discount_label ?? tr('design.discount')} value={`− ${money(x.doc_discount)}`} t={t} />}
      {x.charges.map((c, i) => <TotalRow key={i} label={c.label} value={money(c.amount)} t={t} />)}
      {m.showTax && <TotalRow label={tr('design.taxableValue')} value={money(x.taxable)} t={t} />}
      {m.showTax && (x.is_igst
        ? <TotalRow label="IGST" value={money(x.igst)} t={t} />
        : <><TotalRow label="CGST" value={money(x.cgst)} t={t} /><TotalRow label="SGST" value={money(x.sgst)} t={t} /></>)}
      {x.round_off !== 0 && <TotalRow label={tr('design.roundOff')} value={`${x.round_off > 0 ? '+ ' : '− '}${money(Math.abs(x.round_off))}`} t={t} />}
      <View style={{ marginTop: 4, ...(grand ? { backgroundColor: t.accent, borderRadius: 4, paddingHorizontal: 8 } : { borderTopWidth: 1, borderTopColor: variant === 'card' ? t.accent : t.ink }) }}>
        <TotalRow label={m.type === 'receipt' ? tr('design.amountPaid') : tr('design.total')} value={money(x.total)} t={t} strong color={grand ? onColor(t.accent) : undefined} />
      </View>
      {m.type !== 'receipt' && x.amount_paid > 0 && <>
        <TotalRow label={tr('design.paid')} value={`− ${money(x.amount_paid)}`} t={t} />
        <TotalRow label={tr('design.balanceDue')} value={money(x.balance_due)} t={t} strong />
      </>}
    </View>
  )
}

export function AmountWords({ m, t }: { m: DocModel; t: Theme }) {
  if (!m.showPrices || !m.amountWords) return null
  return <Text style={{ fontFamily: t.body, fontSize: 7.5, color: t.muted, marginTop: 8, fontStyle: 'normal' }}>{m.amountWords}</Text>
}

export function NotesTerms({ m, t }: { m: DocModel; t: Theme }) {
  if (!m.notes && !m.terms) return null
  const block = (label: string, body?: string) => body ? (
    <View style={{ flex: 1 }}>
      <Text style={{ fontFamily: t.body, fontSize: 7, letterSpacing: track(t, 1.2), textTransform: 'uppercase', color: t.muted, marginBottom: 3 }}>{label}</Text>
      <Text style={{ fontFamily: t.body, fontSize: 8, color: t.ink, lineHeight: 1.5 }}>{body}</Text>
    </View>
  ) : null
  return (
    <View wrap={false} style={{ flexDirection: 'row', gap: 20, marginTop: 18 }}>
      {block(m.text.t('design.notes'), m.notes)}
      {block(m.text.t('design.terms'), m.terms)}
    </View>
  )
}

/** Bottom of every page: QR to the online copy, link, page x / y. An invoice without GST is titled Invoice: so is its link. */
// i18n-keys: documents.design.scan.*
export function Footer({ m, t, color }: { m: DocModel; t: Theme; color?: string }) {
  const scan = m.type === 'invoice' && !m.gst ? m.text.t('design.scanInvoice') : m.text.t(`design.scan.${m.type}`)
  return (
    <View fixed style={{ position: 'absolute', bottom: 22, left: 40, right: 40, flexDirection: 'row', alignItems: 'center', borderTopWidth: 0.6, borderTopColor: t.rule, paddingTop: 8 }}>
      <Image src={m.qr} style={{ width: 30, height: 30, marginRight: 8 }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: t.body, fontSize: 7, color: color ?? t.muted }}>{scan}</Text>
        <Text style={{ fontFamily: t.mono, fontSize: 6.5, color: color ?? t.muted }}>{m.viewUrl}</Text>
      </View>
      <Text style={{ fontFamily: t.body, fontSize: 7, color: color ?? t.muted }} render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
    </View>
  )
}

export function Stamp({ m, t }: { m: DocModel; t: Theme }) {
  if (!m.stamp) return null
  return (
    <View style={{ position: 'absolute', top: 150, right: 60, transform: 'rotate(-14deg)', borderWidth: 2.5, borderColor: t.accent, borderRadius: 6, paddingVertical: 4, paddingHorizontal: 14, opacity: 0.85 }}>
      <Text style={{ fontFamily: t.head, fontWeight: 700, fontSize: 22, letterSpacing: track(t, 4), color: t.accent }}>{m.stamp}</Text>
    </View>
  )
}

/** 4×6 in shipping label; designs pass their own header band. */
export function LabelPage({ m, t, header }: { m: DocModel; t: Theme; header: ReactNode }) {
  const to = m.shipTo ?? m.buyer
  const tr = m.text.t
  return (
    <Page size={LABEL_SIZE} style={{ padding: 14, fontFamily: t.body, color: t.ink }}>
      {header}
      <View style={{ marginTop: 10, borderWidth: 1.5, borderColor: t.ink, borderRadius: 4, padding: 10 }}>
        <Text style={{ fontSize: 7, letterSpacing: track(t, 1.4), textTransform: 'uppercase', color: t.muted }}>{tr('design.deliverTo')}</Text>
        <Text style={{ fontFamily: t.head, fontWeight: 700, fontSize: 16, marginTop: 3 }}>{to.name}</Text>
        {to.lines.map((l, i) => <Text key={i} style={{ fontSize: 10, lineHeight: 1.4 }}>{l}</Text>)}
      </View>
      <View style={{ marginTop: 10, flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 6.5, letterSpacing: track(t, 1.2), textTransform: 'uppercase', color: t.muted }}>{tr('design.from')}</Text>
          <Text style={{ fontSize: 8.5, fontWeight: 700, marginTop: 2 }}>{m.seller.name}</Text>
          {m.seller.lines.slice(0, 3).map((l, i) => <Text key={i} style={{ fontSize: 7.5, color: t.muted }}>{l}</Text>)}
        </View>
        <Image src={m.qr} style={{ width: 62, height: 62 }} />
      </View>
      <View style={{ marginTop: 'auto', borderTopWidth: 1, borderTopColor: t.rule, paddingTop: 8, flexDirection: 'row', justifyContent: 'space-between' }}>
        <View>
          <Text style={{ fontSize: 6.5, color: t.muted, textTransform: 'uppercase', letterSpacing: track(t, 1) }}>{tr('design.order')}</Text>
          <Text style={{ fontFamily: t.mono, fontSize: 11, fontWeight: 700 }}>{m.reference ?? m.number}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 6.5, color: t.muted, textTransform: 'uppercase', letterSpacing: track(t, 1) }}>{tr('design.items')}</Text>
          <Text style={{ fontSize: 11, fontWeight: 700 }}>{m.qty(m.lines.reduce((s, l) => s + l.quantity, 0))}</Text>
        </View>
      </View>
    </Page>
  )
}

/** Standard body after the header: parties → items → totals → words → notes. */
export function Body({ m, t, table = 'lined', totals = 'lined', partiesBox, size = 9 }: {
  m: DocModel; t: Theme; table?: TableStyle; totals?: 'lined' | 'card' | 'band' | 'boxed'; partiesBox?: boolean; size?: number
}) {
  const box = partiesBox ? { backgroundColor: t.soft, borderRadius: 6, padding: 10 } : {}
  return (
    <>
      <View style={{ flexDirection: 'row', gap: 16, marginTop: size < 9 ? 12 : 18 }}>
        <View style={{ flex: 1, ...box }}><PartyBlock label={m.labels.from} p={m.seller} t={t} size={size} /></View>
        <View style={{ flex: 1, ...box }}><PartyBlock label={m.labels.to} p={m.buyer} t={t} size={size} /></View>
        {m.shipTo && <View style={{ flex: 1, ...box }}><PartyBlock label={m.labels.ship} p={m.shipTo} t={t} size={size} /></View>}
      </View>
      <ItemsTable m={m} t={t} variant={table} size={size - 0.5} />
      <TotalsBlock m={m} t={t} variant={totals} />
      <AmountWords m={m} t={t} />
      <NotesTerms m={m} t={t} />
    </>
  )
}

export const pageStyle = (t: Theme, extra: object = {}) => ({ paddingTop: 40, paddingBottom: 70, paddingHorizontal: 40, fontFamily: t.body, color: t.ink, fontSize: 9, ...extra })
