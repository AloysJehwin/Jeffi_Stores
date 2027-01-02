import { NextRequest, NextResponse } from 'next/server'
import { orderAddressJoinSql } from '@jeffi/gst'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany } from '@/lib/shared/db'
import { soldUnitPriceSql } from '@/lib/orders/unit-price'
import { buildLabelPDF, type LabelItem } from '@/lib/documents/shipping-label-pdf'
import { providerForOrder } from '@/lib/shipping/providers'
import { delhiveryLabelPackage } from '@/lib/shipping/providers/delhivery'
import { adminApi } from '@/lib/i18n/api-text'
import { storeDisposition } from '@/lib/documents/file-name'
import { fetchPublic } from '@/lib/shared/safe-fetch'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function build4RPDF(pkg: any, awb: string, orderRow: any, items: LabelItem[]): Promise<Buffer> {
  return buildLabelPDF(pkg, awb, orderRow, items)
}

// A label the courier hands over as a link comes under the store's file name; if it can't be read here, the browser goes to the link.
async function linkedLabel(url: string, disposition: () => Promise<string>) {
  const file = await fetchPublic(url, 15 * 1024 * 1024).catch(() => null)
  if (file?.bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return NextResponse.redirect(url)
  return new NextResponse(file.bytes as unknown as BodyInit, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': await disposition() } })
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'orders:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const order = await queryOne<any>(
      `SELECT o.order_number, o.customer_name, o.awb_number, o.total_amount, o.shipping_provider,
              sa.full_name, sa.address_line1, sa.address_line2, sa.landmark,
              sa.city, sa.state, sa.postal_code
       FROM orders o
       ${orderAddressJoinSql('sa', 'o')}
       WHERE o.id = $1`,
      [id]
    )

    if (!order) return NextResponse.json({ error: await adminApi('orderNotFound') }, { status: 404 })
    if (!order.awb_number) return NextResponse.json({ error: await adminApi('noAwbNumberForThisOrder') }, { status: 404 })

    const itemRows = await queryMany<any>(
      `SELECT product_name, variant_name, quantity, ${soldUnitPriceSql('order_items')} AS unit_price, total_price
       FROM order_items WHERE order_id = $1 ORDER BY id`,
      [id]
    )
    const items: LabelItem[] = (itemRows || []).map(r => ({
      name: [r.product_name, r.variant_name].filter(Boolean).join(' — '),
      qty: Number(r.quantity) || 1,
      price: Number(r.unit_price) || 0,
      total: Number(r.total_price) || 0,
    }))

    const pdfSize = request.nextUrl.searchParams.get('size') === '4R' ? '4R' : 'A4'
    const print = request.nextUrl.searchParams.get('print') === '1'
    const inline = request.nextUrl.searchParams.get('inline') === '1'
    const disposition = () => storeDisposition('shipping_label', { number: order.order_number || id.slice(0, 8), party: order.customer_name }, { inline })

    const provider = providerForOrder(order)
    // Shiprocket renders its own label (size is an account setting).
    if (provider.id !== 'delhivery') {
      const lbl = await provider.printLabels([order.awb_number], pdfSize === '4R' ? '4x6' : 'a4')
      if (!lbl.ok) return NextResponse.json({ error: lbl.error }, { status: lbl.status ?? 502 })
      if (lbl.kind === 'url') return await linkedLabel(lbl.url, disposition)
      return new NextResponse(lbl.pdf, { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': await disposition() } })
    }

    if (pdfSize === '4R') {
      const got = await delhiveryLabelPackage(order.awb_number)
      if (!got.ok) {
        const error = got.status === 503 ? await adminApi('delhiveryApiKeyNotConfigured') : got.error
        return NextResponse.json({ error }, { status: got.status })
      }
      const pkg = got.pkg

      const buffer = await build4RPDF(pkg, order.awb_number, order, items)

      if (print) {
        const pdfBase64 = buffer.toString('base64')
        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;}@page{size:4in 6in;margin:0;}iframe{display:block;width:100%;height:100%;border:none;}</style></head><body><iframe id="f" src="data:application/pdf;base64,${pdfBase64}" onload="try{var f=document.getElementById('f');f.contentWindow.focus();f.contentWindow.print();}catch(e){}"></iframe></body></html>`
        return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
      }

      return new NextResponse(buffer as unknown as BodyInit, {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': await disposition(),
          'Content-Length': String(buffer.byteLength),
        },
      })
    }

    const a4 = await provider.printLabels([order.awb_number], 'a4')
    if (!a4.ok) {
      const error = a4.status === 503 ? await adminApi('delhiveryApiKeyNotConfigured') : a4.error
      return NextResponse.json({ error }, { status: a4.status ?? 502 })
    }
    if (a4.kind !== 'pdf') return await linkedLabel(a4.url, disposition)
    const buffer = a4.pdf

    if (print) {
      const pdfBase64 = Buffer.from(buffer).toString('base64')
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;}@page{size:A4;margin:0;}iframe{display:block;width:100%;height:100%;border:none;}</style></head><body><iframe id="f" src="data:application/pdf;base64,${pdfBase64}" onload="try{var f=document.getElementById('f');f.contentWindow.focus();f.contentWindow.print();}catch(e){}"></iframe></body></html>`
      return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
    }

    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': await disposition(),
        'Content-Length': String(buffer.byteLength),
      },
    })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 })
  }
}
