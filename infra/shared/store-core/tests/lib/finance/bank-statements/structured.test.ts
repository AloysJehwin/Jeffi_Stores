// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { failed, money, parsed } from './_fixtures'

const MT940 = `{1:F01HDFCINBBAXXX0000000000}{2:O9401200240405HDFCINBBAXXX00000000002404051200N}{4:
:20:STMT0001
:25:HDFC0001234/50100012345678
:28C:1/1
:60F:C240331INR100000,00
:61:2404010401D15000,00NTRFNONREF//409112345678
:86:UPI/409112345678/RAVI SHANKAR/ravi@okaxis
:61:2404020402C123456,78NTRFHDFCN52024040212345678
:86:NEFT CR RAZORPAY SOFTWARE PVT LTD
HDFCN52024040212345678
:62F:C240402INR208456,78
-}`

const CAMT = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><GrpHdr><MsgId>1</MsgId></GrpHdr><Stmt><Id>S1</Id>
<FrToDt><FrDtTm>2024-04-01T00:00:00</FrDtTm><ToDtTm>2024-04-30T23:59:59</ToDtTm></FrToDt>
<Acct><Id><Othr><Id>123456789012</Id></Othr></Id><Ccy>INR</Ccy><Ownr><Nm>SAMPLE TRADERS</Nm></Ownr><Svcr><FinInstnId><BIC>ICICINBBXXX</BIC></FinInstnId></Svcr></Acct>
<Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="INR">1000.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2024-04-01</Dt></Dt></Bal>
<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="INR">1450.50</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2024-04-30</Dt></Dt></Bal>
<Ntry><Amt Ccy="INR">500.50</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2024-04-02</Dt></BookgDt><ValDt><Dt>2024-04-02</Dt></ValDt><AcctSvcrRef>REF1</AcctSvcrRef>
<NtryDtls><TxDtls><Refs><ClrSysRef>ICICR52024040200001234</ClrSysRef></Refs><RltdPties><Dbtr><Nm>FLIPKART INTERNET PRIVATE LIMITED</Nm></Dbtr></RltdPties><RmtInf><Ustrd>RTGS settlement</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
<Ntry><Amt Ccy="INR">50.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2024-04-03</Dt></BookgDt><AddtlNtryInf>SMS ALERT CHARGES</AddtlNtryInf></Ntry>
<Ntry><Amt Ccy="INR">99.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>PDNG</Sts><BookgDt><Dt>2024-04-04</Dt></BookgDt></Ntry>
</Stmt></BkToCstmrStmt></Document>`

const OFX_SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>INR<BANKACCTFROM><BANKID>KKBK0000123<ACCTID>1234567890<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20240401<DTEND>20240430
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20240402<TRNAMT>2500.00<FITID>1<NAME>CASHFREE PAYMENTS<MEMO>NEFT CASHFREE PAYMENTS INDIA PVT LTD KKBKN52024040211111111</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20240403<TRNAMT>-300.00<FITID>2<NAME>ATM<MEMO>ATM WDL 1234</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>12200.00<DTASOF>20240430</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`

const OFX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="211" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>INR</CURDEF>
<BANKACCTFROM><BANKID>YESB0000001</BANKID><ACCTID>001234567890</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM>
<BANKTRANLIST><DTSTART>20240401</DTSTART><DTEND>20240430</DTEND>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20240405120000[+5:30:IST]</DTPOSTED><TRNAMT>1500.00</TRNAMT><FITID>A1</FITID><NAME>DELHIVERY LIMITED</NAME><MEMO>IMPS 409612345678 DELHIVERY LIMITED COD</MEMO></STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>11500.00</BALAMT><DTASOF>20240430</DTASOF></LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`

describe('MT940', () => {
  it('reads balances, entries and the narrative over several lines', async () => {
    const s = await parsed('stmt.sta', MT940)
    expect(s).toMatchObject({
      bankCode: 'hdfc', format: 'mt940', fileKind: 'mt940', accountNumberMasked: 'XXXX5678', ifsc: 'HDFC0001234', currency: 'INR',
      openingBalancePaise: 10000000, closingBalancePaise: 20845678, warnings: [],
    })
    expect(money(s)).toEqual([['2024-04-01', 1500000, 0, 8500000], ['2024-04-02', 0, 12345678, 20845678]])
    expect(s.lines[0]).toMatchObject({ channel: 'upi', utr: '409112345678', counterparty: 'RAVI SHANKAR', counterpartyVpa: 'ravi@okaxis' })
    expect(s.lines[1]).toMatchObject({ channel: 'neft', utr: 'HDFCN52024040212345678', counterpartyBrand: 'razorpay' })
  })

  it('reads the first account of a file that holds two', async () => {
    const other = MT940.replace(/50100012345678/g, '50100087654321').replace('STMT0001', 'STMT0002')
    const s = await parsed('stmt.sta', `${MT940}\n${other}`)
    expect(s).toMatchObject({ accountNumberMasked: 'XXXX5678', openingBalancePaise: 10000000, closingBalancePaise: 20845678 })
    expect(s.lines).toHaveLength(2)
    expect(s.warnings).toEqual([expect.stringContaining('2 accounts')])
  })

  it('says so when a statement has no entries', async () => {
    const r = await failed('stmt.sta', ':20:STMT0001\n:25:HDFC0001234/50100012345678\n:28C:1/1\n:60F:C240331INR100000,00\n:62F:C240331INR100000,00\n')
    expect(r.error).toBe('no_transactions')
  })
})

describe('CAMT.053', () => {
  it('reads booked entries only, with the parties and clearing reference', async () => {
    const s = await parsed('stmt.xml', CAMT)
    expect(s).toMatchObject({
      bankCode: 'icici', format: 'camt053', accountNumberMasked: 'XXXX9012', accountHolder: 'SAMPLE TRADERS',
      periodFrom: '2024-04-01', periodTo: '2024-04-30', openingBalancePaise: 100000, closingBalancePaise: 145050,
    })
    expect(money(s)).toEqual([['2024-04-02', 0, 50050, 150050], ['2024-04-03', 5000, 0, 145050]])
    expect(s.lines[0]).toMatchObject({ utr: 'ICICR52024040200001234', counterparty: 'FLIPKART INTERNET PRIVATE LIMITED', counterpartyBrand: 'flipkart' })
    expect(s.lines[1]).toMatchObject({ channel: 'charges', counterpartyKind: 'bank' })
  })
})

describe('OFX', () => {
  it('reads an SGML file', async () => {
    const s = await parsed('stmt.ofx', OFX_SGML)
    expect(s).toMatchObject({ bankCode: 'kotak', format: 'ofx', accountNumberMasked: 'XXXX7890', ifsc: 'KKBK0000123', closingBalancePaise: 1220000 })
    expect(money(s)).toEqual([['2024-04-02', 0, 250000, null], ['2024-04-03', 30000, 0, null]])
    expect(s.lines[0]).toMatchObject({ channel: 'neft', utr: 'KKBKN52024040211111111', counterpartyBrand: 'cashfree' })
  })

  it('reads an XML file with a timezone on the date', async () => {
    const s = await parsed('stmt.qfx', OFX_XML)
    expect(s).toMatchObject({ bankCode: 'yes', accountNumberMasked: 'XXXX7890' })
    expect(money(s)).toEqual([['2024-04-05', 0, 150000, null]])
    expect(s.lines[0]).toMatchObject({ channel: 'imps', counterpartyBrand: 'delhivery' })
  })

  it('reads grouped amounts and a decimal comma', async () => {
    const s = await parsed('stmt.ofx', OFX_SGML.replace('<TRNAMT>2500.00', '<TRNAMT>1,50,000.00').replace('<TRNAMT>-300.00', '<TRNAMT>-300,50'))
    expect(money(s)).toEqual([['2024-04-02', 0, 15000000, null], ['2024-04-03', 30050, 0, null]])
  })

  it('says so when the transaction list is empty', async () => {
    const r = await failed('stmt.ofx', '<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>')
    expect(r.error).toBe('no_transactions')
  })
})
