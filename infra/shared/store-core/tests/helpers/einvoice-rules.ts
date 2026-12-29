// What the e-invoice portal adds up before it registers an invoice, by its own error codes:
// https://einvoice6.gst.gov.in/content/validation-rules/ and, for the formulas, the tolerance and the number of places,
// https://einv-apisandbox.nic.in/version1.03/generate-irn.html. It reads the body as it is sent.

type Line = Record<'Qty' | 'UnitPrice' | 'TotAmt' | 'Discount' | 'AssAmt' | 'GstRt' | 'IgstAmt' | 'CgstAmt' | 'SgstAmt' | 'OthChrg' | 'TotItemVal', number> & { SlNo: string; IsServc: string; HsnCd: string; Unit: string }
type Totals = Record<'AssVal' | 'CgstVal' | 'SgstVal' | 'IgstVal' | 'Discount' | 'OthChrg' | 'RndOffAmt' | 'TotInvVal', number>
export interface SentInvoice {
  TranDtls: { SupTyp: string }
  SellerDtls: { Stcd: string }
  BuyerDtls: { Pos: string }
  ItemList: Line[]
  ValDtls: Totals
}

/** "With tolerance limit of +/- One", a rupee. */
const near = (a: number, b: number) => Math.abs(a - b) < 1.000001
const same = (a: number, b: number) => Math.abs(a - b) < 0.001
const places = (v: number, n: number) => Math.abs(v * 10 ** n - Math.round(v * 10 ** n)) < 1e-5

/** The codes the portal would answer, each with its line; none when the invoice's sums pass. */
export function portalErrors({ TranDtls, SellerDtls, BuyerDtls, ItemList, ValDtls: v }: SentInvoice): string[] {
  const errors: string[] = []
  const refuse = (when: boolean, code: string) => void (when && errors.push(code))
  // One state is CGST and SGST; two, or a sale abroad, IGST. Without payment of tax an export's IGST may be 0.
  const abroad = TranDtls.SupTyp.startsWith('EXP')
  const within = !abroad && SellerDtls.Stcd === BuyerDtls.Pos

  for (const i of ItemList) {
    const no = ` line ${i.SlNo}`
    const tax = (i.AssAmt * i.GstRt) / 100
    refuse(!near(i.TotAmt, i.Qty * i.UnitPrice), `2192${no}`)
    refuse(!same(i.AssAmt, i.TotAmt - i.Discount), `2193${no}`)
    refuse(!near(i.TotItemVal, i.AssAmt + i.CgstAmt + i.SgstAmt + i.IgstAmt + i.OthChrg), `2194${no}`)
    refuse(i.CgstAmt !== i.SgstAmt, `2227${no}`)
    refuse(!near(i.CgstAmt, within ? tax / 2 : 0) || (!within && i.CgstAmt > 0), `2234${no}`)
    refuse((within && i.IgstAmt > 0) || (!within && !near(i.IgstAmt, tax) && !(TranDtls.SupTyp === 'EXPWOP' && !i.IgstAmt)), `2235${no}`)
    refuse(!(i.Qty > 0) || !i.Unit, `2238${no}`)
    const money = [i.TotAmt, i.Discount, i.AssAmt, i.IgstAmt, i.CgstAmt, i.SgstAmt, i.OthChrg, i.TotItemVal]
    refuse(!money.every(m => m >= 0 && places(m, 2)) || ![i.Qty, i.UnitPrice].every(q => places(q, 3)), `format${no}`)
  }

  const sum = (key: keyof Line) => ItemList.reduce((s, i) => s + Number(i[key]), 0)
  refuse(!ItemList.length, '2228')
  refuse(!same(v.AssVal, sum('AssAmt')), '2182')
  refuse(!same(v.SgstVal, sum('SgstAmt')), '2183')
  refuse(!same(v.CgstVal, sum('CgstAmt')), '2184')
  refuse(!same(v.IgstVal, sum('IgstAmt')), '2185')
  refuse(!near(v.TotInvVal, sum('TotItemVal') - v.Discount + v.OthChrg + v.RndOffAmt), '2189')
  const { RndOffAmt, ...money } = v
  refuse(!Object.values(money).every(m => m >= 0 && places(m, 2)) || Math.abs(RndOffAmt) > 99.99 || !places(RndOffAmt, 2), 'format')
  return errors
}
