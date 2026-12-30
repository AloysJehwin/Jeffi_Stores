import 'server-only'
import path from 'path'
import type { Policy, Section } from '@/lib/legals/policies'
import { DATE_FORMAT, formatDate, zonedToday } from '@jeffi/i18n'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { storeAddressLine } from '@/lib/catalog/brand'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { tenantLogoBuffer } from '@/lib/documents/store-logo'
import { assetPath } from '@/lib/shared/paths'
import { docText, type DocText } from '@jeffi/i18n/documents'
import { applyScriptFonts, drawableLocale, scriptFonts, scriptsIn } from '@jeffi/i18n/pdf-fonts'

const PDFDocument = eval('require')('pdfkit')

const PAGE_W = 595.28
const PAGE_H = 841.89
const ML = 50
const MR = 50
const CW = PAGE_W - ML - MR

const COLOR_DARK = '#1a3a4a'
const COLOR_BODY = '#222222'
const COLOR_MUTED = '#666666'
const COLOR_RULE = '#dddddd'
const COLOR_ACCENT = '#7cb900'

interface StoreHeading {
  name: string
  phone: string
  email: string
  web: string
  address: string
}

function drawHeader(doc: any, store: StoreHeading, logo?: string | Buffer) {
  doc.rect(0, 0, PAGE_W, 80).fillColor(COLOR_DARK).fill()
  // Tenant logo only (passed in). No platform-logo fallback: the store name text below stands in.
  if (logo) {
    try {
      doc.image(logo, ML, 14, { width: 52, height: 52 })
    } catch {}
  }
  doc.font('Helvetica-Bold').fontSize(20).fillColor('#ffffff')
  doc.text(store.name.toUpperCase(), ML + 64, 22, { lineBreak: false })
  doc.font('Helvetica').fontSize(8).fillColor('#cfe1c5')
  if (store.address) doc.text(store.address, ML + 64, 46, { width: CW - 64, lineBreak: false })
  doc.text([store.phone, store.email, store.web].filter(Boolean).join('  |  '), ML + 64, 58, {
    width: CW - 64,
    lineBreak: false,
  })
}

function drawFooter(doc: any, store: StoreHeading, pageNum: number, totalPages: number, text: DocText, today: string) {
  const y = PAGE_H - 36
  doc
    .moveTo(ML, y)
    .lineTo(PAGE_W - MR, y)
    .lineWidth(0.5)
    .strokeColor(COLOR_RULE)
    .stroke()
  doc.font('Helvetica').fontSize(8).fillColor(COLOR_MUTED)
  doc.text(`© ${today.slice(0, 4)} ${store.name} · ${store.web}`, ML, y + 8, { lineBreak: false })
  doc.text(text.t('design.pageOf', { page: pageNum, total: totalPages }), PAGE_W - MR - 80, y + 8, { width: 80, align: 'right', lineBreak: false })
}

// undefined → the flagship's own seal; null → no seal (a tenant that has uploaded none).
function drawSeal(doc: any, text: DocText, seal: string | Buffer | null | undefined, today: string, timeZone: string) {
  if (seal === null) return
  const sealSrc = seal ?? assetPath('images', 'jeffi-seal.png')
  const SEAL_SIZE = 110
  const x = PAGE_W - MR - SEAL_SIZE
  const y = PAGE_H - 36 - SEAL_SIZE - 20
  try {
    doc.opacity(0.85)
    doc.image(sealSrc, x, y, { width: SEAL_SIZE, height: SEAL_SIZE })
    doc.opacity(1)
  } catch {}
  // Date inside seal
  const cx = x + SEAL_SIZE / 2
  const cy = y + SEAL_SIZE / 2
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#5b21b6')
  const shown = text.date(today, () => formatDate(today, 'en', DATE_FORMAT, timeZone))
  doc.text(shown, cx - 30, cy - 4, { width: 60, align: 'center', lineBreak: false })
}

function ensureRoom(doc: any, neededHeight: number, currentY: number, drawHeaderFn: () => void): number {
  const maxY = PAGE_H - 60 // leave room for footer + seal
  if (currentY + neededHeight > maxY) {
    doc.addPage()
    drawHeaderFn()
    return 100
  }
  return currentY
}

function renderSection(doc: any, section: Section, startY: number, drawHeaderFn: () => void): number {
  let y = startY
  y = ensureRoom(doc, 28, y, drawHeaderFn)

  doc.font('Helvetica-Bold').fontSize(12).fillColor(COLOR_DARK)
  doc.text(section.heading, ML, y, { width: CW })
  y = doc.y + 6

  doc.font('Helvetica').fontSize(10).fillColor(COLOR_BODY)

  if (Array.isArray(section.body)) {
    for (const item of section.body) {
      const lineHeight = doc.heightOfString(item, { width: CW - 18, lineGap: 1.5 })
      y = ensureRoom(doc, lineHeight + 6, y, drawHeaderFn)
      doc
        .circle(ML + 4, y + 5, 1.5)
        .fillColor(COLOR_ACCENT)
        .fill()
      doc.fillColor(COLOR_BODY)
      doc.text(item, ML + 14, y, { width: CW - 18, lineGap: 1.5, align: 'justify' })
      y = doc.y + 4
    }
  } else {
    const lineHeight = doc.heightOfString(section.body, { width: CW, lineGap: 1.5 })
    y = ensureRoom(doc, lineHeight + 4, y, drawHeaderFn)
    doc.text(section.body, ML, y, { width: CW, lineGap: 1.5, align: 'justify' })
    y = doc.y + 6
  }

  return y + 6
}

/** `locale`: the reader's language for the document's own words; the policy text comes as given. */
export async function generatePolicyPDF(
  policy: Policy,
  branding?: { logo?: string | Buffer; seal?: string | Buffer | null },
  locale?: string | null
): Promise<Buffer> {
  const identity = await getStoreIdentity()
  const logo = branding?.logo ?? (await tenantLogoBuffer()) ?? undefined
  const store: StoreHeading = {
    name: identity.name,
    // Shoppers are never shown the store's phone number.
    phone: '',
    email: identity.email,
    web: identity.web,
    address: await storeAddressLine(),
  }
  // The seal's date and the footer's year are today in the store's zone.
  const { timeZone } = await getStoreRegion()
  const today = zonedToday(timeZone)
  const wanted = locale || 'en'
  const fonts = await scriptFonts(scriptsIn(wanted, [policy, store]))
  // Without its script's font the document's own words stay English: readable, where they would print blank.
  const text = await docText(drawableLocale(wanted, fonts))
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, bufferPages: true })
    applyScriptFonts(doc, fonts)
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const drawHeaderFn = () => drawHeader(doc, store, logo)

    doc.addPage()
    drawHeaderFn()

    let y = 100
    doc.font('Helvetica-Bold').fontSize(20).fillColor(COLOR_DARK)
    doc.text(policy.title, ML, y, { width: CW })
    y = doc.y + 6

    doc.font('Helvetica').fontSize(10).fillColor(COLOR_MUTED)
    doc.text(policy.description, ML, y, { width: CW, lineGap: 1 })
    y = doc.y + 4

    doc.fontSize(8.5).fillColor(COLOR_MUTED)
    doc.text(text.t('policy.lastUpdated', { date: policy.lastUpdated }), ML, y, { lineBreak: false })
    y += 16

    doc
      .moveTo(ML, y)
      .lineTo(PAGE_W - MR, y)
      .lineWidth(0.5)
      .strokeColor(COLOR_RULE)
      .stroke()
    y += 14

    for (const section of policy.sections) {
      y = renderSection(doc, section, y, drawHeaderFn)
    }

    // Acknowledgement block on the last page (creates new page if needed)
    y = ensureRoom(doc, 60, y, drawHeaderFn)
    y += 8
    doc
      .moveTo(ML, y)
      .lineTo(PAGE_W - MR, y)
      .lineWidth(0.5)
      .strokeColor(COLOR_RULE)
      .stroke()
    y += 12
    doc.font('Helvetica').fontSize(9).fillColor(COLOR_MUTED)
    doc.text(
      text.t('policy.authorisedCopy', { title: policy.title, url: `${store.web}/legal/${policy.slug}` }),
      ML,
      y,
      { width: CW - 130, lineGap: 1.5, align: 'justify' }
    )

    // Stamp the seal on every page + draw the footer
    const range = doc.bufferedPageRange()
    const total = range.count
    for (let i = 0; i < total; i++) {
      doc.switchToPage(range.start + i)
      drawSeal(doc, text, branding?.seal, today, timeZone)
      drawFooter(doc, store, i + 1, total, text, today)
    }

    doc.end()
  })
}
