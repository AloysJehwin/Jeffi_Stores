import { NextRequest, NextResponse } from '../../next'
import { authenticateAdmin } from '../../auth'
import { hasScope } from '../../lib/scopes'
import { queryMany, queryOne } from '@jeffi/tenancy'
import { generateQuotationPDF, QuotationBusiness } from '../../lib/quotation-pdf'
import { localeColumns, QUOTATION_RECIPIENT } from '../../lib/doc-text'
import { inDocumentLanguage } from '../../lib/item-names'
import { getStoreRegion } from '../../lib/store-region'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'quotations:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

    const qt = await queryOne<any>(`SELECT *, ${localeColumns(QUOTATION_RECIPIENT)} FROM quotations WHERE id = $1`, [id])
    if (!qt) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const items = await queryMany(`SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY position`, [id])

    const settingsRows = await queryMany<{ key: string; value: string }>(
      `SELECT key, value FROM site_settings WHERE key LIKE 'business_%' OR key LIKE 'bank_%'`,
      []
    )
    const s: Record<string, string> = {}
    for (const row of settingsRows) s[row.key] = row.value || ''

    const business: QuotationBusiness = {
      gstin: s.business_gstin || '',
      legalName: s.business_legal_name || '',
      tradeName: s.business_trade_name || '',
      address: s.business_address || '',
      state: s.business_state || '',
      stateCode: s.business_state_code || '',
      phone: s.business_phone || '',
      email: s.business_email || '',
      bankName: s.bank_name || '',
      bankAccount: s.bank_account || '',
      bankIfsc: s.bank_ifsc || '',
      bankBranch: s.bank_branch || '',
      city: s.business_city || '',
      whatsapp: s.business_whatsapp || '',
      taxId: s.business_vat_id || '',
    }

    const pdfItems = (await inDocumentLanguage(items || [], qt, 'description', 'replace')).map((item: any) => ({
      description: item.description,
      hsn_code: item.hsn_code,
      gst_rate: Number(item.gst_rate),
      quantity: Number(item.quantity),
      unit: item.unit,
      rate: Number(item.rate),
      discount_pct: Number(item.discount_pct),
      amount: Number(item.amount),
    }))

    // After every read above: the store's region decides currency, dates and GST blocks.
    const buffer = await generateQuotationPDF(qt, pdfItems, { ...business, region: await getStoreRegion() })
    const filename = `quotation-${qt.quote_number.replace(/\//g, '-')}.pdf`

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(buffer.length),
      },
    })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Failed to generate PDF' }, { status: 500 })
  }
}
