# Bank statement formats

Store owners upload a bank statement in admin Finance. The parser turns it into transaction lines, which reconciliation links to finance records. This page is the reference for what the parser reads, bank by bank, and where each fact comes from.

Every name, account number, UPI ID and reference below is a placeholder (`<NAME>`, `SAMPLE STORES`, `XXXX1234`, `<RRN>`, `<UTR>`).

## 1. Purpose and where the code lives

Everything is in `infra/shared/store-core/src/lib/finance/bank-statements/`, server only (`index.ts` imports `server-only`).

| File | What it does |
|---|---|
| `index.ts` | Entry points `parseBankStatement` and `listSupportedBanks`. Any thrown error comes back as a result value. |
| `types.ts` | The contract. Money is integer paise; dates are ISO `yyyy-mm-dd`. |
| `parse.ts` | The flow: size check, sniff, pick a reader, assemble. |
| `sniff.ts` | What the file really is, from its bytes; text decoding. |
| `cells.ts` | Limits, `StatementError`, cell cleaning, formula defusing, `normLabel`. |
| `grid.ts` | Workbooks (XLS, XLSX, SpreadsheetML), HTML "Excel" files and delimited text to rows of cells. |
| `pdf.ts`, `positioned.ts` | A PDF's text layer as positioned words (pdfjs), and the table rebuilt from word positions (PDF and fixed-width text). |
| `columns.ts` | Header synonyms, header detection, Dr/Cr marker columns. |
| `table.ts` | Rows under the header to lines: wrapped narrations, footers, totals, opening and closing rows. |
| `values.ts` | Dates, amounts, account masking. |
| `meta.ts` | Preamble and footer facts: account, IFSC, holder, period, balances. |
| `mt940.ts`, `camt053.ts`, `ofx.ts` | The structured readers; `structured.ts` is their shared draft. |
| `tabular.ts`, `build.ts` | Table and preamble into a draft; draft into the contract (masking, narration, balances, bank). |
| `detect.ts`, `banks.ts` | Which bank the file is from; the bank presets. |
| `balance.ts` | Running-balance checks and warnings. |
| `narration.ts`, `brands.ts` | Channel, UTR, counterparty and brand. |

### Calling it

```ts
import { parseBankStatement, listSupportedBanks } from '@/lib/finance/bank-statements'

const r = await parseBankStatement({ fileName: file.name, bytes, password, bankHint: 'tmb' })
if (!r.ok) {
  // r.error: 'unsupported_format' | 'password_required' | 'wrong_password' | 'no_transactions' | 'unreadable'
  // r.detail: a fixed sentence safe to show; r.candidates: bank codes the file points to
} else {
  for (const l of r.statement.lines) { /* l.txnDate, l.creditPaise, l.utr, l.counterpartyBrand */ }
}
const banks = listSupportedBanks() // { code, name, fileKinds, confidence }[], presets first, 'generic' last
```

The result is `{ ok: true, statement } | { ok: false, error, detail?, candidates? }`.

- The statement has `bankCode`, `bankName`, `format`, `fileKind`, `accountNumberMasked`, `ifsc`, `accountHolder`, `currency` (default `INR`), `periodFrom` and `periodTo` (else the first and last line dates), `openingBalancePaise`, `closingBalancePaise`, `lines` and at most 20 `warnings`.
- `format` is the matched signature plus the file kind (`hdfc-netbanking-xls`), else `generic-<kind>`, `mt940`, `camt053` or `ofx`.
- A line has `index`, `txnDate`, `valueDate`, `description`, `reference`, `debitPaise` and `creditPaise` (exactly one above zero), `balancePaise` (negative when overdrawn), `channel`, `utr`, `counterparty`, `counterpartyVpa`, `counterpartyKind`, `counterpartyBrand` and `raw` (the cells, keyed by header).
- `fileKinds` in `listSupportedBanks()` says what a bank's channels export. It does not limit reading: the reader is chosen from the file's bytes for every bank.

### Adding or fixing a bank

Edit the preset in `banks.ts`: `code`, `name`, `ifsc` (4-letter prefixes), `bic` (first four letters of the SWIFT code), `names` (a regex for the name printed above or below the table), `fileKinds`, `confidence` and `formats`.

A format is `sig(id, ...labels)`. Every label must be in the header. Labels are written as `normLabel()` leaves them: lower case; `.`, `:`, `#`, `_` and `*` become spaces; spaces around `/` go; `(INR)`, `(Rs.)`, `₹` and `in Rs` are removed. So `Chq./Ref.No.` is `chq/ref no`, `Withdrawal Amount (INR )` is `withdrawal amount` and `VALUE_DATE` is `value date`.

- A label `columns.ts` does not know does not map. Add it to `EXACT` (or a `roleOf` rule) first, or the header is not found at all.
- The longest matching signature wins. When two banks share it, the header alone names neither bank.
- Guard `names` when another bank's name contains it: `bank of india` must not match Union, State or Central Bank of India.
- Add a new IFSC prefix to `BANK_SEGMENT` in `brands.ts`, so a bank code in a narration is not read as the counterparty.

`infra/shared/store-core/tests/lib/finance/bank-statements/tabular.test.ts` builds a synthetic CSV for every signature in `BANKS`: a preamble with an account number, IFSC `<prefix>0001234` and a period, the header, then a Razorpay NEFT credit and a Shiprocket UPI debit. It checks the bank, format, masking, period, balances, channel, UTR and brand. A preset with no signature is checked through the generic reader, and `detect.test.ts` checks every IFSC prefix. Anything unusual (credit before debit, one amount column with Dr/Cr, a text "Excel", a two-row header, newest first, cut narrations) gets a hand fixture in `tabular.test.ts` under `bank exports`, or in `pdf.test.ts` for a PDF. Fixtures are made up; never paste a real statement.

## 2. How a file is read

1. Refuse an empty file or one over 15 MB.
2. Sniff the bytes (below) and pick a reader.
3. PDF, workbook, HTML, SpreadsheetML and delimited or fixed-width text become rows of cells; `table.ts` finds the header and reads the lines, `meta.ts` the facts around them. MT940, CAMT.053 and OFX have their own readers.
4. `build.ts` masks the holder's account number, reads each narration, settles sides and balances, and names the bank.

### Sniffing

Content first, extension second (`sniff.ts`):

1. `%PDF-` within the first 1 KB: PDF.
2. ZIP (`PK 03 04`): XLSX. OLE2 (`D0 CF 11 E0 A1 B1 1A E1`) or a BIFF record: XLS.
3. PNG, JPEG, GIF, gzip, RAR or 7z: refused.
4. Anything else is decoded as text (UTF-8 or UTF-16 by BOM, UTF-16 by its zero bytes, strict UTF-8, else Windows-1252) and refused if it looks binary. Then, in order: OFX (`OFXHEADER:` or `<OFX>`), CAMT (`BkToCstmrStmt` or `camt.05x`), SpreadsheetML (the Office spreadsheet namespace and `<Workbook`), HTML (`<table` with `<td>` or `<th>`), MT940 (`:20:`, `:25:` and a `:60:` or `:61:` tag), else delimited text.

So SBI's ".xls", which is tab-separated text, and KVB's ".xls", comma text with `="..."` cells, read as delimited text. An ".xls" that is an HTML table or SpreadsheetML (some net banking downloads; HDFC's and ICICI's may be) reads as a table too.

- Delimited text tries `,`, tab, `;` and `|`, and keeps the one that splits most lines into the same number of fields (3 or more). If that finds no transactions, the text is read as a fixed-width report by character columns.
- `fileKind` reports what the file is: `pdf`, `xlsx`, `xls`, `mt940`, `camt053` or `ofx`. Text keeps an `.xls` or `.xlsx` extension; HTML and SpreadsheetML are `xls`; `.txt`, `.prn` and `.asc` are `txt`; the rest `csv`.

### Finding the header

`columns.ts` scans the first 400 rows. A header row needs a date (or value date) column, an amount (a debit and credit pair, or one amount column) and at least 3 known labels, with at most one cell that reads as data. The best score wins (known labels, plus one each for a description and a balance column), so the preamble is skipped whatever its length.

- **Two-row headers.** A row is stacked with the row below when that row holds no dates or amounts and the pair scores higher (`Withdrawal` above `Amt.`). In a PDF two close lines are merged by horizontal overlap (Axis `Init.` over `Br`, ICICI `Withdrawal Amount` over `(INR )`).
- **PDF and fixed-width text.** Words are grouped into phrases at several gaps (0.6, 0.35 and 1.0 line heights in a PDF; 1 and 2 characters in text); the best header reading wins, and on a tie the one with fewer stray words. Column edges go in the emptiest stretch of the data rows between two labels, because narrations are left-aligned and amounts right-aligned.
- **Workbooks.** Up to 20 sheets; the sheet whose table has most lines wins. At most 60 columns.
- A bank's own transaction id (`Tran Id`, `Transaction Id`) is the reference only when there is no cheque, ref or UTR column.
- Columns are mapped by header text, never by position. Credit before debit (SBI YONO, Canara, Bandhan corporate), value date before transaction date (ICICI) and the reference after the amounts (HDFC TXT) all read the same way.

### Detecting the bank

`detect.ts`, in this order:

1. `bankHint`, the user's pick (`generic` counts as none). If the file says another bank, the pick wins and a warning says so.
2. The IFSC from the preamble (a line naming `IFS` or `IFSC` wins), else the first IFSC-shaped code in the preamble or footer that belongs to a preset.
3. The BIC: the MT940 sender in the SWIFT envelope, or the CAMT account servicer.
4. The bank name (`names`) printed most often, then first, in the preamble and footer.
5. The header signature, only when one bank alone has the longest match.

Narrations are not searched: they carry other banks' IFSCs and names. The format is the chosen bank's longest matching signature, else `generic-<kind>`. On a failure `candidates` lists every bank a clue pointed to, so the upload screen can suggest one.

### Dates and amounts

`values.ts`. Dates are day first. A file is read month first only when some date has a "month" above 12 and none a day above 12.

- Accepted: `dd/mm/yy`, `dd/mm/yyyy`, `dd-mm-yyyy`, `dd.mm.yyyy`, `d Mon yyyy`, `dd-Mon-yy(yy)` in any case (`03-Sep-2023`, `31-MAR-20`, `5 Jul 2023`), `Month dd, yyyy` with or without the space (`August 04, 2025`), `yyyy-mm-dd`, `yyyymmdd` and `ddmmyyyy`.
- A trailing time (`25/03/2021 04:10:30 PM`, ` 00:00:00`) or short bracketed part is dropped. Two-digit years below 70 are 20xx.
- Spreadsheet serial numbers are read as dates only in workbooks.

Amounts come back as integer paise:

- Commas may sit in Indian (`1,21,000.00`) or western (`121,000.00`) places, and both occur within one bank. A comma anywhere else means the cell is not an amount.
- A `Cr` or `Dr` (or `C`, `D`) mark before or after the figure, glued, spaced, dotted or bracketed: `2,64,457.00Cr`, `150.00 (Dr)`, `22869.00 Cr.`.
- `₹`, `Rs` or `INR` before or after (`INR20,000.00`).
- Negatives: a leading or trailing minus, or brackets (`(1,234.00)`).
- `-`, `—`, `nil`, `na`, `null` and `none` are zero, like `0.0` and `0.00`. A third decimal rounds.

Sides:

- Debit and credit columns are read as sizes. A row with both is netted, with a warning.
- With one amount column the side comes from a Dr/Cr column beside it, a mark on the amount, or a minus sign. An amount with no side at all is settled from the running balance.
- A Dr/Cr column beside the balance is the balance's own; a `Dr` balance is negative. A marker column counts only when 80% of its values read as Dr/Cr.

### Narrations over several rows, footers and opening rows

`table.ts` sorts each row under the header: dated with money (a transaction), dated without money (its amount is on a lower line), money without a date, or narration text only.

- A text-only row continues the open line when it sits within 2.5 line gaps. In a PDF, text printed above a vertically centred date goes in front of that line. In a spreadsheet the row continues the line above.
- Money without a date becomes its own line with the date of the line above, and a warning.
- Pieces join with a space, or with none where a piece ends or starts on `/ - * : | _`. A joined-up copy is kept to find a UTR split across lines.
- A cut first line printed again in full below it (Bank of Baroda branch report) keeps one copy. Canara's `Chq: <num>` line becomes the reference.

Skipped rows:

- Rows of only `-`, `=`, `*`, `_`, `~` or `.`, and a repeated header (60% of the header's labels, at least 3).
- Undated totals: `Total`, `Totals`, `Grand Total`, `Transaction Total`, `Sub Total`, `Page Total`.
- Page furniture: `Page n`, `Page n of m`, `n/m`, `(Contd`, `CONTINUOUS STATEMENT`, `null null …`, `generated on`, `printed on`, `downloaded by`, customer care, toll free, registered office, `CIN`, web addresses, DICGC lines, `discrepancy`, `please contact/send/notify`, `Records from n`, `All dates are`.

A footer phrase on an undated row ends the table for the rest of that page; a repeated header on a later page starts it again. The phrases: statement summary, transaction overview, end of (the) statement or report, computer, system or auto generated, generated through, does not require (a or any) signature, requires no signature, authenticated statement, unless (the) constituent, Dr count, Cr count, `** End`, legend(s), statement legends, abbreviations used or are, mandatory disclaimer, disclaimer, important messages or information, beware of phishing, `Note:`, `* denotes`, effective available balance, a line that starts `Available Balance` (Indian Bank), there is no financial transaction.

Opening and closing rows are taken as balances, not kept as lines: `Opening Balance`, `Balance B/F`, `B/F`, `Brought forward`, `Balance forward` (dated or not; `Your` in front is allowed), and `Closing Balance`, `Balance C/F`, `C/F`, `Carried forward`. The figure is the balance cell, else the row's last amount. A labelled balance in the preamble or footer wins over these rows.

### Preamble labels

`meta.ts` reads up to 120 rows above the header and 80 footer rows. A label cell and its value cell are first joined as `Label : value`.

| Fact | Labels it reads |
|---|---|
| Account | `Account No`, `Account Number`, `A/c No`, `Acct No`, `AC No`; else `Account :`, `A/c :`, `Statement of account :`; else `for A/c <no>`, `for account <no>`, `of account <no>`. Digits, `X` or `*`, 6 to 28 characters. |
| IFSC | Any `XXXX0nnnnnn` code; one on a line naming `IFS` or `IFSC` wins. |
| Holder | `Account Holder Name`, `A/C Holder Name`, `Account Name`, `A/C Name`, `Customer Name`, `Name of Customer`, `Account Holder`, or a line starting `Name` or `To`, then `:` or `-`. `M/S.` is dropped; the value stops at the next label (account, IFSC, branch, address, date, period and so on). |
| Currency | `Currency` and a 3-letter code. |
| Period | A line with `period`, `statement from`, `statement date`, `from`, `between` or `duration` and two dates; or `Start Date`/`From Date` and `End Date`/`To Date`. |
| Opening | `Opening Balance` (optionally `on <date>`), `Balance B/F`, `Brought forward`, `Balance on <date>`, `Balance as on <date>`, then an amount; or `Opening Balance` over its value in a summary row. |
| Closing | `Closing Balance` (optionally `on <date>`), `Balance C/F`, `Carried forward`; in the footer also `Balance as on <date>`; or `Closing Bal…` over its value in a summary row. |

A preamble amount needs paise (`1,234.00`) unless it ends the line, so a date's day is never read as a balance.

### Balance checks

`balance.ts` runs once the lines are built:

- **Order.** Newest-first files are found from the first and last dates, or, when those are equal, from which order breaks the balance chain less. Lines are checked oldest first and returned as printed.
- **Unsigned amounts.** The balance change decides the side. Without one, narration words decide (`TO`, `/DR/`, `DEBIT`, `WITHDRAWAL`, `ATM`, `POS`, `CHARGES` against `BY`, `/CR/`, `CREDIT`, `DEPOSIT`, `INT PD`, `REFUND`, `REVERSAL`, `SALARY`); else it stays a deposit, with a warning.
- **Opening** not printed: the first line's balance less that line. **Closing** not printed: the last balance.
- Each balance must equal the one before plus the line, within 1 paisa.

| Warning | When |
|---|---|
| The balance does not follow on from the line before at line … | A break in the chain; up to 5 line numbers are listed. |
| The closing balance printed (…) differs from the last line's balance (…) | A printed closing balance and the last balance disagree. |
| Opening balance plus the lines (…) does not match the closing balance (…) | No break, but the ends don't add up. |
| … an amount with no Dr/Cr mark and no balance to tell; read as deposits | Unsigned amounts nothing could settle. |
| Line n had both a withdrawal and a deposit; the difference was kept | A netted row. |
| n rows without a date took the date of the row above | Undated money rows. |
| n rows with no amount were left out | Dated rows with no money. |
| The file looks like a … statement; it was read as …, as chosen | `bankHint` disagrees with the file. |
| The entries do not add up from the opening balance to the closing balance | MT940 or CAMT entries against their two balances. |
| … could not be read and were left out; the ledger balance is dated before the last transaction | MT940 and OFX readers. |

### Limits

From `cells.ts`: files up to 15 MB; 50,000 rows or entries (a grid stops at 52,000 and is refused, leaving room for a preamble and footer); 60 columns; 1,000 characters a cell (references 120); 1,500 PDF pages; 20 sheets.

- **Password PDFs.** A locked PDF without a password answers `password_required`; a wrong one answers `wrong_password`. The password goes only to pdfjs. Nothing logs the file, its cells or the password.
- Many net banking PDFs have only an owner password and open as they are. Rules for the rest vary by bank and channel and are reported only by third parties (for example https://www.getzype.com/blog/finance/bank-statement-password/). The uploader types the password; it is never guessed or stored.
- A password-protected workbook is `unreadable`, with the advice to remove the password and upload again. A PDF with no text layer (a scan) is `unreadable`: download the statement again from net banking.

### Safety

- Every cell is untrusted. Control and zero-width characters go, whitespace collapses, and `="0012345"` (KVB) or `_0012345` (SBI) loses its text forcing.
- Kept text that a spreadsheet would run as a formula loses its leading `=`, `+`, `-`, `@`, tab or CR. Numbers keep their sign (`-000123`, `-1,234.00 Dr`). This covers narrations, references and `raw`.
- The holder's own account number keeps only its last 4 digits (`XXXX5678`) in `accountNumberMasked`. It is replaced the same way wherever it appears in narrations, references, `raw` cells and named counterparties, with or without leading zeros. Other parties' numbers stay as printed; banks mostly mask them already.
- CAMT files with a DTD or entities are refused. OFX is read with patterns, never as markup.
- A library's error never reaches the caller: it becomes `unreadable` with a fixed sentence.

### Error codes

| `error` | When |
|---|---|
| `unsupported_format` | An image, archive or binary file; a text, sheet or PDF with no transaction table; not a readable MT940, CAMT or OFX. `candidates` names banks the file points to. |
| `password_required` | The PDF is locked and no password was given. |
| `wrong_password` | The password given does not open it. |
| `no_transactions` | A table, MT940 statement or OFX list with no entries. |
| `unreadable` | Empty, over 15 MB, too many rows or pages, a damaged or password-protected workbook, a damaged or scanned PDF, XML that is malformed or has a DTD, PDF reading not available, or any unexpected failure. |

## 3. Confidence legend

| Label | Meaning | Preset `confidence` |
|---|---|---|
| V-real | The header was seen in a real statement or export (values masked). | `verified` |
| V-oss | The header comes from an open-source parser or config built on real exports. | `verified` |
| Reported | A secondary description (help page, guide, search summary); the wording is not exact. | Not enough alone: kept only as an extra signature of a `verified` bank. |
| Inferred | Reasoning, with its basis given. | `inferred`: no signature, or a partial one (KVB). |

`confidence` is per bank, not per layout; the bank sections label each layout. `listSupportedBanks()` passes it on, so the upload screen can say which banks are read from published layouts.

## 4. Summary

| Code | Bank | IFSC | Confidence | File kinds | Note |
|---|---|---|---|---|---|
| `tmb` | Tamilnad Mercantile Bank | TMBL | verified | pdf, xls, xlsx, csv | PDFs V-real (e-statement, branch); spreadsheets not seen |
| `sbi` | State Bank of India | SBIN | verified | pdf, xls, csv, mt940 | ".xls" is TSV text; YONO puts credit before debit |
| `hdfc` | HDFC Bank | HDFC | verified | pdf, xls, xlsx, csv, txt, mt940 | Delimited TXT, XLS and three PDF variants |
| `icici` | ICICI Bank | ICIC | verified | pdf, xls, xlsx, csv, txt, mt940 | Value date before transaction date; XLS inferred |
| `axis` | Axis Bank | UTIB | verified | pdf, xls, xlsx, csv | BIC `AXIS`; CSV signature from synthetic fixtures |
| `kotak` | Kotak Mahindra Bank | KKBK | verified | pdf, xls, xlsx, csv, mt940 | Signed single amount column; balance Dr/Cr column |
| `pnb` | Punjab National Bank | PUNB | verified | pdf, xls, xlsx, csv | Net banking and PNB ONE newest first |
| `bob` | Bank of Baroda | BARB | verified | pdf, xls, xlsx, csv, txt | Branch report repeats cut narrations |
| `canara` | Canara Bank | CNRB | verified | pdf, xls, xlsx, csv | Deposits before withdrawals; `Chq:` lines |
| `union` | Union Bank of India | UBIN | verified | pdf, xls, xlsx | `(Dr)`/`(Cr)` on amounts; newest first |
| `boi` | Bank of India | BKID | verified | pdf, xls, xlsx | Emailed-statement header read from a scan |
| `indian` | Indian Bank | IDIB | verified | pdf, xls, xlsx | One layout, config only |
| `iob` | Indian Overseas Bank | IOBA | verified | pdf, xls, xlsx, csv | `NARATION` (sic) |
| `central` | Central Bank of India | CBIN | verified | pdf, xls, xlsx | One layout, config only |
| `uco` | UCO Bank | UCBA | inferred | pdf, xls, xlsx | No layout; generic reader |
| `idbi` | IDBI Bank | IBKL | verified | pdf, xls, xlsx | Dates with time; `CR/DR` column |
| `indusind` | IndusInd Bank | INDB | verified | pdf, xls, xlsx, csv | `Withdrawl` (sic) |
| `yes` | Yes Bank | YESB | verified | pdf, xls, xlsx, csv, txt, mt940 | `Running Balance` |
| `idfc` | IDFC First Bank | IDFB | verified | pdf, xls, xlsx | Account summary above the header |
| `federal` | Federal Bank | FDRL | verified | pdf, xls, xlsx, mt940 | Balance `DR/CR` column |
| `sib` | South Indian Bank | SIBL | verified | pdf, xls, xlsx, txt | BIC `SOIN`; one 2019 sample |
| `kvb` | Karur Vysya Bank | KVBL | inferred | pdf, xls, xlsx, csv, txt | Partial CSV header |
| `cub` | City Union Bank | CIUB | verified | pdf, xls, xlsx | `TO`/`BY` narrations |
| `rbl` | RBL Bank | RATN | inferred | pdf, xls, xlsx | No layout; generic reader |
| `au` | AU Small Finance Bank | AUBL | inferred | pdf, xls, xlsx, csv | No layout; generic reader |
| `equitas` | Equitas Small Finance Bank | ESFB | inferred | pdf, xls, xlsx | No layout; generic reader |
| `dcb` | DCB Bank | DCBL | verified | pdf, xls, xlsx | One 2025 sample |
| `bandhan` | Bandhan Bank | BDBL | verified | pdf, xls, xlsx | Four layouts; corporate puts credit first |
| `karnataka` | Karnataka Bank | KARB | verified | pdf, xls, xlsx | Same template family as TMB Layout A |
| `generic` | Other bank | | inferred | csv, xls, xlsx, pdf, txt, mt940, camt053, ofx | Header synonyms only (section 8) |

Shared headers: `Date | Particulars | Chq. No. | Withdrawals | Deposits | Balance` is TMB 2017, Bank of Baroda branch, SIB and Karnataka Bank; `Date | Particulars | Withdrawals | Deposits | Balance` is TMB Layout A and Canara net banking. For these the IFSC or the printed name decides the bank.

## 5. Banks

Sources cited below:

- **Config**: layout config of about 50 PDF formats built from real statements, https://github.com/Krakenxwd/source/blob/HEAD/sbi-life-portal-master/sbi-life-portal-master/prerequisite/data/bank_format_config.json (profile names in brackets).
- **Tally**: TallyPrime Auto-BRS list (updated 26 Feb 2025), https://help.tallysolutions.com/tally-prime/banking-utilities/list-of-banks-supported-by-tallyprime-for-e-payments-auto-brs-and-cheque-formats/ . It says which file types a bank's business exports come in, not their layout.
- **raptar**: https://github.com/raptar231/indian-bank-statement-parser (anonymised real fixtures). **ComplyEaze**: https://github.com/ComplyEaze/bridge (`bridge-bank-statement`, profiles measured on real statements).
- **Samples**: real statements on public document sites and in public court filings. They are not linked, because they carry personal data.

### Tamilnad Mercantile Bank (`tmb`)

Top priority. IFSC `TMBL` (`TMBL0000<nnn>`). Core banking is Infosys Finacle; retail net banking moved to Finacle Digital Engagement Hub (DEH) in 2025, and no export from the new portal has been seen.

| Channel | Output | Seen |
|---|---|---|
| eConnect net banking | Online statement up to 93 days; longer through General Services > Service Request > Offline Account Statement, emailed within 48 hours | File types not documented |
| mBank app | PDF `TMB_Mobile_<epochms>.pdf` | Layout A, V-real |
| e-statement | PDF `ACSTMT-<ACCNO>-<epochms>.pdf` (2024) | Layout A, V-real |
| DigiLobby app | Statement emailed as PDF or XLS; the email says the password is the Digi-PIN | Email only |
| Branch statement, probably also the offline request | PDF headed `STATEMENT FOR ACCOUNT NO` | Layout B, V-real |
| Tally Auto-BRS | Excel, CSV | Header not published |

**Layout A, e-statement PDF** (3 samples: savings 2023, loan 2023, savings 2024). Signature `tmb-estatement`.

- Header: `Date | Particulars | Withdrawals | Deposits | Balance` (2023); `Date | Particulars | Withdrawals | Deposits | Balance (INR)` (2024). No cheque or value-date column.
- Dates `DD-Mon-YYYY` in rows (`03-Sep-2023`); `DD-MM-YYYY` on the period line.
- Amounts in separate columns. The balance has no Cr/Dr; a loan balance has a leading minus (`-2,03,121.08`). Grouping is Indian in 2023 and western in 2024.
- Preamble read: `Statement for account number <ACCNO> Between <DD-MM-YYYY> and <DD-MM-YYYY>` (account and period), `Name` (holder), `IFSC Code`. `Customer ID`, `A/c Type`, `Branch Code`, `MICR Code` and the contact lines are not used.
- Rows: `Opening Balance <AMT>` first and `Closing Balance <AMT>` last, both undated, are taken as the two balances.
- Footer: `*This is an auto generated e-statement and does not require any signature.` (2024: `This is an autogenerated statement and does not require any signature.`) and `This is an authenticated statement. …` end the table; the address note and the bank's registered address follow.

**Layout B, branch or offline statement** (3 samples: current account 2017, current account general 2021-22, savings 2025). Current accounts get this layout from the branch, so business statements most likely look like it. Signature `tmb-branch`.

- Header, between dashed lines: `TRAN DATE | VALUE_DATE | PARTICULARS | CHQ.NO. | WITHDRAWALS | DEPOSITS | BALANCE` (2021 on; the underscore is literal); `DATE | PARTICULARS | CHQ.NO. | WITHDRAWALS | DEPOSITS | BALANCE` (2017).
- Dates `DD-MM-YYYY` in both date columns, usually equal (2021 on); `DD-Mon-YYYY` in 2017, with the opening row in capitals (`04-JAN-2017 B/F 0`).
- Balance with `Cr` glued on (`2,64,457.00Cr`); zero is `0.00` with no suffix; `Dr` on an overdrawn balance is expected but not seen. Indian grouping.
- Preamble read: `IFSC CODE : TMBL0000<nnn>` in the letterhead, `TO: M/S. <FIRM>` (holder, `M/S.` dropped; a `PROP.<NAME>` line follows for a proprietorship), `STATEMENT FOR ACCOUNT NO : <ACCNO> FOR THE PERIOD FROM <DD-MM-YYYY> to <DD-MM-YYYY>`.
- Rows: a `<DATE> B/F <AMT>` row opens 2017 statements. From 2021 an unlabelled balance sits before the first posting, so the opening is worked back from the first line. Pages end `Page Total: <W> <D> <BAL>Cr` then `(Contd ... <n> )`; later pages start `CONTINUOUS STATEMENT TO ACCOUNT NO : <ACCNO>   Page : <n>`, a dashed line and the header again. All are skipped. There is no closing label: the last balance is the closing balance.
- PARTICULARS is about 18 to 25 characters wide and cut, not wrapped (`To Cheque Book Iss`, `Chrgs for NEFT Pay`, `Cash Handling Char`), so names and UTRs can be partial. A plain narration with CHQ.NO. filled reads as a cheque.

**Spreadsheet exports, inferred.** No TMB XLS or CSV header has been found on the web, GitHub or Tally. Expect the Layout A or B columns with the same preamble rows above; either signature would match. The DEH-era eConnect export is unknown.

| Narration | Meaning |
|---|---|
| `UPI/<RRN>/<NAME>/<BANK4>/<NOTE>` (note e.g. `Payment from PhonePe`); B: `UPI/<RRN>/<VPA or NAME>` | UPI; the side comes from the amount column |
| `UPIADJ/<REF>/<DD-MM-YYYY>` | UPI adjustment or reversal |
| `IMPS/<NAME>/<RRN>/<BANK4>/IMPS Txn`; B: `IMPS by <AGENT>/<REF>`, `IMPS/APIBANKING/<REF>` | IMPS |
| B: `NEFT/<NAME>/<UTR>`, `RTGS/<NAME>/<UTR>` | NEFT, RTGS, in or out |
| `MBank/<REF>/Trby<NAME>` | mBank transfer (`Trby` is cut off the name) |
| `ATM/CASH/<TERMID>/<CARD MASK>`; `BY CASH`; B: `BNA/CASH/<REF>/<n>`, `CS/<BR>/SELF` | ATM cash, cash deposit, deposit machine, self-cheque withdrawal |
| `AnnFee/<REF>/Jul24-25`; B: `Chrgs for RTGS …`, `Chrgs for NEFT …`, `SMS CHARGE OCT-DEC`, `Folio charges-<Mon>-`, `OUT CHQ RET CHRGS/<REF>` | Charges |
| `<ACCNO>:Normal Int.Coll:<DD-MM-YYYY> to <DD-MM-YYYY>`, `<ACCNO>:Penal Int.Coll:…` | Loan interest; the account number is masked |
| `<LENDER TEXT>/<REF>` | ACH or NACH debits |

Detection: `TAMILNAD MERCANTILE BANK`, `TMB` or a `TMBL0` IFSC in the preamble or footer. Sources: samples (6 statements and one DigiLobby email); https://filekey.in/banks/tamilnad-mercantile-bank ; https://www.outlookbusiness.com/corporate/how-9000-cr-error-forced-tamilnad-mercantile-bank-to-rebuild-its-tech ; https://apps.apple.com/us/app/id901809079 ; Tally.

### State Bank of India (`sbi`)

- **Channels:** OnlineSBI PDF and "Excel" (TAB-separated text, whatever the extension); YONO e-statement; SBI Quick; branch printouts. YONO Business lists `MT940 Download [Corporate]` as an API (https://apihub.yonobusiness.sbi/doc).
- **Headers:** `.xls` (V-real): `Txn Date | Value Date | Description | Ref No./Cheque No. | Debit | Credit | Balance` (8 spaces before `Debit`, a trailing TAB). Net banking PDF (V-real, V-oss): the same, or with `Branch Code` before `Debit` (newer and corporate). YONO (V-real): `Date | Transaction Reference | Ref.No./Chq.No. | Credit | Debit | Balance`. SBI Quick (V-oss): `Txn Date | Value Date | Description | Debit | Credit | Balance`. Mobile (V-oss): `Date | Details | Ref No./Cheque No | Debit | Credit | Balance` and `Txn Date | Value Date | Description | Ref/Cheque No. | Debit | Credit | Balance`. Branch or loan (V-real): `Post Date | Value Date | Details | Chq.No | Debit | Credit | Balance`.
- **Values:** `d Mon yyyy` with the day unpadded (`5 Jul 2023`; in PDF text the year can wrap to the next line); YONO `dd-mm-yy` with `-` for empty; branch `dd/mm/yy` and balances like `16,58,000.00Dr`. Indian grouping; an empty `.xls` cell holds one space. Oldest first.
- **Preamble read:** `Account Name`, `Account Number : _<17 digits>` (underscore dropped), `IFS (Indian Financial System) Code`, `Balance on <date> :` or `Balance as on <date> :` (opening), `Start Date`, `End Date`, `Account Statement from … to …`; YONO footer `Your Opening Balance on <date>:`, `Your Closing Balance on <date>:`, account masked `XXXXXXX1234`. **Footer:** `**This is a computer generated statement and does not require a signature` ends the table; `There is no financial transaction` for an empty period; YONO `TRANSACTION OVERVIEW` and a `null null …` row after the header (skipped).
- **Quirks:** the Ref column holds `TRANSFER TO <ACCT>`, `TRANSFER FROM <ACCT>` or a cheque number, never a UTR, and is not used for one. **Sources:** https://github.com/satheeshds/bluecoins-txn-helper (`sbi-txns.xls`); raptar (`v2023_e`); ComplyEaze; Config (`SBI`, `SBI_2`, `SBI_3`, `SBI_MOBILE`, `SBI_MOBILE_2`, `SBI_CORPORATE`); https://github.com/krishnakuruvadi/portfoliomanager (`ppf_sbi_xls.py`); https://github.com/tejanshsachdeva/UTR ; samples.

### HDFC Bank (`hdfc`)

- **Channels:** NetBanking delimited TXT, XLS and PDF; emailed e-statement PDF (2019); combined e-statement PDF (2024). PDFs are encrypted.
- **Headers (V-oss):** XLS and NetBanking PDF: `Date | Narration | Chq./Ref.No. | Value Dt | Withdrawal Amt. | Deposit Amt. | Closing Balance`. Delimited TXT: `Date | Narration | Value Dat | Debit Amount | Credit Amount | Chq/Ref Number | Closing Balance` (space-padded comma text, line 1 blank, `Value Dat` cut in the file, `0.00` on the empty side, zero-padded references). E-statement 2019: `Date | Narration | Chq. / Ref No. | Value Date | Withdrawal Amount | Deposit Amount | Closing Balance*`. Combined 2024: `Txn Date | Narration | Withdrawals | Deposits | Closing Balance`, with `Value Dt <DD/MM/YYYY>` and `Ref <REF>` inside the narration. Variants in open-source tests: `Ref No.`, `Cheq/Ref.No.`, `Val Dt`.
- **Values:** `DD/MM/YY` (TXT, XLS), `DD/MM/YYYY` (PDF); separate columns; no suffix on the balance.
- **Preamble read:** `Account No :`, `RTGS/NEFT IFSC :`, `From : <DD/MM/YYYY> To : <DD/MM/YYYY>`; the holder only when a name label is printed. The summary `Opening Balance | Dr Count | Cr Count | Debits | Credits | Closing Bal` (2024: `Opening Balance | Debit Amount | Credit Amount | Closing Balance | Debit Count | Credit Count`) gives both balances from its value row. **Footer:** `STATEMENT SUMMARY` ends the table; then `**END OF STATEMENT**` or `*** End of Statement ***`, `This is a computer generated statement and does not require signature.`, the earmarked-funds note and the registered office.
- **Sources:** https://github.com/ananthakumaran/paisa ; https://github.com/neerajg1320/react-excel-tally (`src/banks/hdfc.js`); raptar; https://github.com/Fynora/finora ; https://github.com/akshithraob/sift ; Config.

### ICICI Bank (`icici`)

- **Channels:** net banking detailed statement as XLS or PDF (`OpTransactionHistory<DD-MM-YYYY>`); monthly e-statement PDF; corporate statements.
- **Headers:** detailed statement PDF (V-real, V-oss): `S No. | Value Date | Transaction Date | Cheque Number | Transaction Remarks | Withdrawal Amount (INR ) | Deposit Amount (INR ) | Balance (INR )` (some files drop the space before `(`); the XLS of the same report is expected to match (inferred). E-statement (V-oss): `DATE | MODE** | PARTICULARS | WITHDRAWALS | DEPOSITS | BALANCE`, also with DEPOSITS first. Corporate (V-oss): `Sl No | Tran Id | Value Date | Transaction Date | Transaction Posted Date | Cheque no/Ref No | Transaction Remarks | Withdrawal (Dr) | Deposit (Cr) | Balance`; `SR. NO. | DATE | TRANSACTION ID | VALUE DATE | PARTICULARS | DEPOSITS | WITHDRAWLS | BALANCE` (sic); `Sr No | Value Date | Transaction Date | Cheque Number | Transaction Remarks | Debit Amount | Credit Amount | Balance(INR)`; `Tran Date | Value Date | Particulars | Location | Chq.No | Withdrawals | Deposits | Balance (INR)`.
- **Values:** `DD/MM/YYYY`; detailed-statement amounts ungrouped (`650.00`), the empty side `0.0` or blank. `Transaction Date` is the line date; `Value Date` the value date.
- **Preamble read:** `Search Account Number <ACCNO>(INR) - <NAME>` (account), `Transaction Date from <DD/MM/YYYY> to <DD/MM/YYYY>`; e-statement `Statement of Transactions in Savings Account Number: <ACCNO> in INR for the period <Month D, YYYY> - <Month D, YYYY>`. **Footer:** `Legends Used in Account Statement`, `Legends for transactions in your account statement` and `This is a system-generated statement…` end the table; corporate pages close with `Page Total` or `Total` (skipped).
- **Sources:** Config; https://github.com/akshithraob/sift ; https://github.com/dmadan86/waves (mostly synthetic); samples; Tally.

### Axis Bank (`axis`)

- **Channels:** retail and corporate PDF; Excel and CSV exist (Tally) but no real header was seen. BIC prefix `AXIS`.
- **Headers:** retail PDF (V-oss): `Tran Date | Chq No | Particulars | Debit | Credit | Balance | Init. Br` (the last label wraps over two lines; its values are the 4-digit initiating branch). Corporate PDF (V-oss): `Tran Date | Value Date | Transaction Particulars | Chq No | Amount(INR) | DR/CR | Balance(INR) | Branch Name`. CSV `SRL NO | Tran Date | CHQNO | PARTICULARS | DR | CR | BAL | SOL`: synthetic fixtures only (inferred), kept as `axis-netbanking`.
- **Values:** `DD-MM-YYYY`; rows may be ungrouped while the opening balance is grouped.
- **Preamble read:** `Statement of Axis Account No :<ACCNO> for the period (From : <DD-MM-YYYY> To : <DD-MM-YYYY>)`, `IFSC Code :`. **Rows:** `OPENING BALANCE` first, `TRANSACTION TOTAL` skipped, `CLOSING BALANCE` taken; `End of Statement` ends the table.
- **Sources:** Config; raptar.

### Kotak Mahindra Bank (`kotak`)

- **Channels:** several PDFs and Excel; Tally lists Excel, CSV and MT940.
- **Headers (V-oss):** Excel: `Sl. No. | Transaction Date | Value Date | Description | Chq / Ref number | Debit | Credit | Balance | Dr / Cr` (`Dr / Cr` is the balance's side). PDF: `Date | Narration | Chq/Ref No | Withdrawal (Dr)/ Deposit (Cr) | Balance` (one amount column) and `Date | Narration | Chq/Ref No | Withdrawal (Dr) | Deposit(Cr) | Balance`. Current account: `# | TRANSACTION DATE | VALUE DATE | TRANSACTION DETAILS | CHQ / REF NO. | DEBIT/CREDIT(₹) | BALANCE` (`DEBIT/CREDIT(₹)` is the amount). Portfolio: `Date | Transaction Details | CHEQUE/REFERENCE# | DEBIT | CREDIT | BALANCE`.
- **Values:** Excel `DD/MM/YYYY hh:mm AM` (time dropped) and `DD/MM/YYYY`; PDFs `DD-Mon-YYYY`.
- **Preamble read:** `Account No :`, `Period :`, `Currency :`. `Statement Summary` ends the table. Narrations not collected.
- **Sources:** Config; react-excel-tally (`src/banks/kotak.js`); https://github.com/Riyaban583/bank-statement-digitizer ; Tally.

### Punjab National Bank (`pnb`)

- **Channels:** net banking (Finacle FEBA) PDF; PNB ONE app PDF; branch printout; Tally Excel and CSV.
- **Headers:** net banking (V-real, V-oss): `Transaction Date | Cheque Number | Withdrawal | Deposit | Balance | Narration` (labels wrap over two lines). PNB ONE (V-real, V-oss): `Date | Instrument ID | Amount | Type | Balance | Remarks` (also `Amount(INR)`; Type `DR`/`CR`). Branch (V-real): `Date | Withdrawal | Deposit | Balance | Alpha CHQ. NO. | Narration`.
- **Values:** `dd/mm/yyyy` (net banking, PNB ONE; newest first), `dd-mm-yyyy` (branch; oldest first, no commas, balances `22869.00 Cr.`). PNB ONE amounts have no commas; loan balances are negative.
- **Preamble read:** `Account Statement for Account Number<NUM>`, `Customer Name:`, `IFSC Code:`, `Statement Period : <from> to <to>`; branch `Statement of Account No: <NUM>`, `Statement for Period : <from> to <to>`. **Footer:** `Abbreviations are as under: …` and `***Generated through PNB ONE***` end the table.
- **Sources:** Config (`PNB`, `PNB_2`); https://github.com/PriyeshPandey2000/indian-bank-statement-parser ; samples; Tally.

### Bank of Baroda (`bob`)

- **Channels:** bob World net banking and app PDFs (help pages also offer Excel and TXT); branch Finacle report; Tally Excel and CSV.
- **Headers:** branch report (V-real): `DATE | PARTICULARS | CHQ.NO. | WITHDRAWALS | DEPOSITS | BALANCE`. bob World (V-oss): `DATE | NARRATION | CHQ.NO. | WITHDRAWAL (DR) | DEPOSIT (CR) | BALANCE`; `DATE | NARRATION | CHQ.NO. | WITHDRAWAL(DR) | DEPOSIT(CR) | BALANCE(INR)`; `Serial No | Transaction Date | Value Date | Description | Cheque Number | Debit | Credit | Balance` (a two-line header).
- **Values:** branch `dd-mm-yy`, net banking `dd/mm/yyyy` (`dd-mm-yyyy` also read); `Cr`/`Dr` glued to balances; Indian grouping.
- **Preamble read:** `A/C Name :`, `A/C Number :`, `IFSC CODE: BARB0XXXXXX`, `Statement of account for the period of <from> to <to>`; bob World `Main Account Holder Name :`, `Account No :`, `IFSC Code :`, `Statement Period from <from> to <to>`. **Rows:** `B/F` opens, `Page Total: <dr> <cr> <bal>Cr` skipped; `Note: Cheques received in inward clearing…`, `Unless the constituent notifies…` and `IMPORTANT MESSAGES FOR YOU` end the table.
- **Quirks:** the branch report prints a cut first narration line, then the whole one (one copy kept). Net banking is newest first, prints the header on page 1 only, masks some account numbers (`123XXXXXXXX456`), cuts narrations at about 50 characters and has no opening, closing or total rows. **Sources:** Config (`BOB`, `BOB_2`, `BOB_3`, `BOB_CORPORATE`); ComplyEaze; https://github.com/NIVETHVM/bank-statement-parser ; samples; Tally.

### Canara Bank (`canara`)

- **Channels:** net banking and mobile PDF; old CBS printout; Tally Excel and CSV.
- **Headers (V-real, V-oss):** net banking: `Date | Particulars | Deposits | Withdrawals | Balance` (deposits first). Old CBS: `TRANS DATE | VALUE DATE | BRANCH | REF/CHQ.NO | DESCRIPTION | WITHDRAWS | DEPOSIT | BALANCE`. A third variant, `Txn Date | Value Date | Cheque No. | Description | Branch Code | Debit | Credit | Balance`, is Reported only and has no signature.
- **Values:** `dd-mm-yyyy`, Indian grouping; old CBS `31-MAR-20`, western grouping.
- **Preamble read:** `Statement for A/c XXXXXXXXXX1234 for the period 01-Nov-2023 to 31-Jan-2024`, `Name`, `IFSC Code`. **Rows:** `Opening Balance`; each transaction ends with a `Chq: <num>` line (the reference; `Chq: 0` gives none); `Closing Balance`; `END OF STATEMENT`, `DISCLAIMER`, `UNLESS THE CONSTITUENT`, `BEWARE OF PHISHING` and `COMPUTER OUTPUT` end the table.
- **Sources:** Config (`CANARA`, `CANARA_2`); NIVETHVM; samples; Tally.

### Union Bank of India (`union`)

- **Channels:** Vyom PDF; net banking PDF; older Finacle FEBA net banking; Tally Excel.
- **Headers:** Vyom (V-real, V-oss): `S.No | Date | Transaction Id | Remarks | Amount(Rs.) | Balance(Rs.)`. Net banking (V-oss): `Tran Id | Tran Date | Remarks | Amount (Rs.) | Balance (Rs.)`. Old FEBA (V-real): `Date | Remarks | Tran Id | UTR Number | Instr. ID | Withdrawals | Deposits | Balance`.
- **Values:** `dd/mm/yyyy` (also `dd-mm-yyyy`), newest first. Vyom amounts `150.00 (Dr)` and balances `528.50 (Cr)`, no thousands separator; old FEBA western grouping.
- **Preamble read:** `Name`, `IFSC`, `Account Number`, `Currency`, `Statement Period` (`01/07/2023 To 31/07/2023`); old FEBA `Account No`, `IFSC Code`, `Statement Period From -<from> To <to>`. **Footer:** `Closing Balance <amt> Cr` (closing); `This is system generated statement and does not require signature` and `Statement Legends` end the table.
- **Quirks:** Vyom repeats the header on every page; `Transaction Id` (`S<digits>`, `AA<digits>`) is the reference only when no UTR column exists. **Sources:** Config (`UNION`, `UNION_2`); ComplyEaze; samples.

### Bank of India (`boi`)

- **Channels:** emailed consolidated statement; mPassbook PDF; Tally Excel.
- **Headers:** emailed statement (V-real, read from a scan, so approximate): `Date | Particulars | Chq/Vouch(er) No | Withdrawal | Deposit | Balance`; the signature uses `chq/vouch(er) no` literally. mPassbook (V-oss): `Transaction Date | Instrument Id | Narration | Debit | Credit | Balance`.
- **Values:** `09-Apr-2021`. **Preamble read:** `A/C Number:`, `Statement Of Account from : 01 OCT 2021 to 31 MAR 2022`; mPassbook `Name of Customer`, `Account No`. **Rows:** `Opening Balance` taken, `Grand Total` skipped; mPassbook `This is a computer generated statement…` and `Effective available balance as on …` end the table.
- **Quirks:** the mPassbook markers match IOB's, probably one vendor template (inferred). **Sources:** Config (`BOI`); samples; Tally.

### Indian Bank (`indian`)

- **Header (V-oss):** `TRANSACTION DATE | PARTICULARS | WITHDRAWALS | DEPOSIT(S) | BALANCE` (`TRANSACTION DATE` wraps; the config pattern says `DEPOSIT`, its column list `DEPOSITS`). A label's `(S)` is read as `S`, so `DEPOSIT(S)` matches the `deposits` signature. The table ends at `Available Balance`.
- **Preamble read:** `Customer Name`, `Account Number`, `Statement Period`, `Branch IFSC`, `Currency :`. Dates and amounts not given (inferred: `dd/mm/yyyy` or `dd-mm-yyyy`, Indian grouping). Channels: PDF and Excel (Tally). **Sources:** Config (`IDIB`); Tally.

### Indian Overseas Bank (`iob`)

- **Channels:** branch and net banking PDF; mPassbook PDF; Tally Excel and CSV.
- **Headers:** branch and net banking (V-real, V-oss): `DATE | CHQ NO | NARATION | COD | DEBIT | CREDIT | BALANCE` (sic `NARATION`; `CHQ NO` wraps; `COD` holds a transfer code such as `TRF` and is ignored). mPassbook (V-oss): `Date (Value Date) | Particulars | Ref No./Cheque No | Transaction Type | Debit(Rs) | Credit(Rs) | Balance(Rs)`; a bracketed tail is dropped from a date, and `Transaction Type` is ignored beside separate debit and credit columns.
- **Values:** `30-JUN-2017`; no commas. **Preamble read:** `Account Number - <NUM> <NAME> <BRANCH> (<code>)`, `IFSC CODE : IOBA0…`, `Statement for the period from 01/06/2017 to 30/11/2017`; mPassbook `Name of Customer`, `Account No`, `IFS Code`. **Footer:** `* denotes cancelled transaction` and `This is a computer generated statement…` end the table.
- **Sources:** Config (`IOB`, `IOB_CORPORATE`); samples.

### Central Bank of India (`central`)

- **Header (V-oss):** `Post Date | Value Date | Branch Code | Cheque Number | Account Description | Debit | Credit | Balance`. Another parser assumes `Date | Particulars | Chq/Ref No. | Debit | Credit | Balance` without provenance; the generic reader takes that shape too.
- **Preamble read:** `STATEMENT OF ACCOUNT from <date> to <date>`, `Account Number :`, `IFSC Code`. `END OF STATEMENT` ends the table. Dates and amounts not confirmed. Channels: PDF and Excel (Tally). **Sources:** Config (`CBI`); https://github.com/Ronit1909-ops/Arthavault (`cbi.py`); Tally.

### UCO Bank (`uco`)

No layout and no signature, so the generic reader handles it (section 8). A third-party summary (Reported) lists value date, transaction time, mode, narration, type, amount, running balance and reference: one `Amount` column with a Dr/Cr `Type` column, which the generic reader takes. Tally lists Excel. **Sources:** Tally.

### IDBI Bank (`idbi`)

- **Channels:** net banking PDF (Finacle FEBA report `OpTransactionHistoryUX5`); e-statement; Tally Excel.
- **Headers:** net banking (V-real): `Srl | Txn Date | Value Date | Description | Cheque No | CR/DR | CCY | Amount (INR) | Balance (INR)`. 2026 e-statement (Reported, exact text not confirmed), kept as `idbi-estatement`: `S.No | Txn Date | Value Date | Description | Cheque No | Withdrawals (Dr) | Deposits (Cr) | Balance (INR)`.
- **Values:** `Txn Date` carries a time (`25/03/2021 04:10:30 PM`), which is dropped; `CR/DR` holds `Cr.`/`Dr.`; `CCY` is `INR`. Newest first.
- **Preamble read:** `Primary Account Holder Name :`, `Account No :`, `Transaction Date From : <dd/mm/yyyy> to: <dd/mm/yyyy>`. **Footer:** `Statement Summary:-` (with `Dr Count | Cr Count | Debits | Credits`), `This is an account statement generated through Net Banking and does not require signature.` and `Important Information:` end the table.
- **Narrations:** `Int Coll:<from> to <to>`, `SMS_CHARGE_FOR_OCT20_TO_DEC20` (underscores read as spaces), `<ACCNO>:Int.Pd:…`, `ANNUAL_CARDFEE_<BIN>******<last4>_MAY20`, `PMSBY Renewal FY…`. **Sources:** samples; https://github.com/Ronit1909-ops/Arthavault (`idbi.py`); Tally.

### IndusInd Bank (`indusind`)

- **Header (V-oss):** `Date | Particulars | Chq./Ref.No. | Withdrawl | Deposit | Balance` (sic `Withdrawl`; some versions `Withdrawal`; both are signatures).
- **Preamble read:** `Account No.`, `Period`, `Currency :`; the header sits just below `Effective Available Balance`. `Page : <n>/<n>` is skipped. Dates and narrations not collected.
- Channels: PDF titled `IndusInd Account Statement`; Tally Excel and CSV. **Sources:** Config; Tally.

### Yes Bank (`yes`)

- **Header (V-oss):** `Transaction Date | Value Date | Cheque No/Reference No | Description | Withdrawals | Deposits | Running Balance` (variants `Balance`, `Cheque No/ Reference No`). In PDF text `Transaction` and `Date` sit on two lines; the two label rows are stacked.
- **Preamble read:** `Transaction details for your account number <ACCNO> (SAVING) (Currency - INR)` (account and currency), `IFSC Code:`, `Period:`. `Mandatory disclaimer` ends the table.
- Channels: PDF (Apache FOP); Tally Excel, CSV, MT940 and Delimited. **Sources:** Config; Tally.

### IDFC First Bank (`idfc`)

- **Header (V-oss):** `Transaction Date | Value Date | Particulars | Cheque No | Debit | Credit | Balance` (variant `Cheque No.`), below an account summary that ends with `Closing Balance`.
- **Preamble read:** `ACCOUNT NO :`, `STATEMENT PERIOD :`, `CUSTOMER NAME :`, `IFSC :`, `CURRENCY :`; the summary's `Closing Balance` when printed as label and value. `------- End of the statement -------` ends the table.
- Channels: PDF; Tally Excel. **Sources:** Config; Tally.

### Federal Bank (`federal`)

- **Headers (V-oss):** `Date | Value Date | Particulars | Tran Type | Cheque Details | Withdrawals | Deposits | Balance`; `Date | Value Date | Particulars | Tran Type | Tran ID | Cheque Details | Withdrawals | Deposits | Balance | DR/CR` (`DR/CR` is the balance's side). `Tran Type` (`TFR`, `FT`) is ignored; `Cheque Details` is the reference.
- **Values:** rows `DD-MON-YYYY`; period line `Statement of Account for the period <YYYY-MM-DD> to <YYYY-MM-DD>`.
- **Preamble read:** `Name`, `Account Number`, `IFSC`, `Currency`, the period line. **Rows:** `Opening Balance` (with `Cr`) and `Closing Balance` taken; `GRAND TOTAL` skipped; `****END OF STATEMENT****` ends the table.
- **Quirks:** narrations `UPI IN/<RRN>/…`, `UPI OUT/<RRN>/…`, `NFT/<NAME>/<REF>/<BANK>` (a leading `NFT/` is read as NEFT). Channels: FedNet PDF; Tally Excel and MT940. **Sources:** Config; https://github.com/fadi134/personal-finance-tracker ; Tally.

### South Indian Bank (`sib`)

- **Channels:** the SIBerNet guide (2012) lists display, text, "Money", tab and Excel formats and print; today's options are not confirmed. BIC `SOIN`.
- **Header (V-real, one 2019 branch-style PDF):** `DATE | PARTICULARS | CHQ.NO. | WITHDRAWALS | DEPOSITS | BALANCE`.
- **Values:** `DD-MM-YY` (`18-09-19`); balance with `Cr`; comma grouping.
- **Preamble read:** `STATEMENT OF ACCOUNT FOR THE PERIOD FROM <date> to <date>`; the bank name. **Rows:** `<date> B/F <amt>Cr` opens; `Page Total:` and `Grand Total:` skipped; `This is an authenticated statement.` ends the table.
- **Quirks:** same family as TMB Layout B. Narrations `POS Trn/ ID No. <REF> (<MERCHANT>)`, `<REF>/UPI/<BANK>/<RRN>/<NAME>/UPI/…`, `ATM Trn/Self/ID No. <REF> (<BR> ATM)/CWDR/<REF>/<DATE>`, `Int.Pd:<date> to <date>`. **Sources:** a 2012 SIBerNet user guide (not linked); samples; Tally.

### Karur Vysya Bank (`kvb`)

- **Channels:** the "Excel" download is comma-separated text, with the account written `="<ACCNO>"` (unwrapped) and cheque numbers as floats (`123456.0`). Tally lists Excel, CSV and Delimited.
- **Header (partial, V-oss):** the row whose first cell is `Transaction Date`, within the first 20 rows; it also has `Cheque No.`, `Description` and `Credit`. Debit, balance and value-date labels are not confirmed, so the signature `kvb-csv` uses the four known labels and the preset stays `inferred`.
- **Values:** `DD-MM-YYYY HH:MM:SS` (time dropped). A preamble row has `Account Number` in one cell and the number in the next (read).
- **PDF (weak):** a `B/F` opening line; rows start `DD-MMM-YYYY` and end with debit, credit and balance; header not seen. Narrations like `NEFT-<UTR>-<NAME>-<PLACE>-…`. **Sources:** https://github.com/Venkatesh2304/myerpv3 (`bank/parsers.py`); Tally.

### City Union Bank (`cub`)

- **Header (V-real, 2022-23 and 2025-26):** `DATE | DESCRIPTION | CHEQUE NO | DEBIT | CREDIT | BALANCE`.
- **Values:** `DD/MM/YYYY`; Indian grouping; no suffix.
- **Preamble read:** `ACCOUNT NO : <ACCNO>`, `IFSC : CIUB0000<nnn>`, `STATEMENT OF ACCOUNT from <DD/MM/YYYY> to <DD/MM/YYYY>`. The holder is printed under `CUSTOMER DETAILS :`, which is not a holder label, so it is not read.
- **Rows:** no opening row (worked back from the first line); `TOTAL <debits> <credits> <closing>` skipped; `END OF STATEMENT - from Internet Banking` ends the table; registered-office and `CIN` lines skipped.
- **Narrations** (`TO` = debit, `BY` = credit; many end in `::<5-digit code>`): `TO ONL UPI/DR/<RRN>/<NAME>/<BANK4>/<VPA>/<NOTE>::<nnnnn>`, `BY NEFT TRF:<NAME> <UTR>:`, `BY ONL 0000IMPSTMB<REF>:<NAME>/IMPS::<nnnnn>`, `TO POS:RR NO:<RRN>:<REF>-<MERCHANT> <CITY>TNIN:`, `TO ATM WDL:<REF>-<LOCATION> TNIN:`, `TO MONTHLY MAINTENANCE CHARGES:FOR MONTH <MMYYYY>:<REF>`, `BY CREDIT INTEREST:99999`.
- Channels: internet banking PDF; Tally Excel. **Sources:** samples; Tally.

### RBL Bank (`rbl`)

No layout and no signature: generic reader. Retail e-banking offers set periods and "Search Transactions"; the MyBizBank app emails statements (up to 92 days) and its Download Centre sends 500+ records as PDF, Excel or Word. A file once thought to be RBL's was ICICI's detailed statement. **Sources:** https://online.rbl.bank.in/corp/FAQs.pdf ; https://webassets.rbl.bank.in/document/bizbank/bizbank-user-guide.pdf ; Tally.

### AU Small Finance Bank (`au`)

No layout: generic reader. Net banking downloads statements as PDF, XLS or CSV; the AU 0101 Business app has Download Statement. **Sources:** https://www.au.bank.in/support/contact-us/business/accounts/operative-account-details/how-can-i-download-my-account-statement ; https://www.au.bank.in/support/contact-us/retail/accounts/balance-and-transactions-and-statement/how-can-i-view-download-my-account-statement-on-au-0101-app ; Tally.

### Equitas Small Finance Bank (`equitas`)

No layout: generic reader. Net banking: Quick Links > Bank Statement, view or download as PDF or Excel (a community answer, possibly dated). **Sources:** https://community.goniyo.com/t/niyox-account-statment-should-provided-in-pdf-and-excel/7392 ; Tally.

### DCB Bank (`dcb`)

- **Header (V-real, one 2025 sample):** `Date* | Transaction Details | Cheque Number | Withdrawals | Deposits | Balance` (the `*` is dropped).
- **Values:** `DD-MM-YYYY`; comma grouping; no suffix.
- **Preamble read:** `IFSC:`, `Customer Name:`, `Statement Period: <DD-MM-YYYY> To <DD-MM-YYYY>`, `Account Number:` (printed masked, so there is nothing to scrub). Summary `Opening Balance` and `Closing Balance` taken, `Total` skipped; customer-care, registered-office and `Page <x> of <n>` lines skipped.
- **Narrations:** `UPI:PAY:<RRN>/<NAME>/<BANK>`, `UPI:REC:<RRN>/<NAME>/<BANK>`, `DCBCWD ATM DCB<REF>/…`, `SB Int.****<n>:Pd:<from> to <to>`, `NACH-DR-<ENTITY>-<REF>`.
- Channels: net banking PDF (`Dcb-Account-Statement<epoch>.pdf`); business internet banking "mini" or "detailed" statements; Tally Excel. **Sources:** https://www.dcb.bank.in/ways-to-bank/dcb-business-internet-banking ; samples; Tally.

### Bandhan Bank (`bandhan`)

- **Headers (V-real):** retail 2022: `Date | Description | Debit/Credit | Amount | Balance` (side, then amount). E-statement 2025: `Transaction Date | Value Date | Description | Amount | Dr / Cr | Balance`. Corporate: `S.No | Transaction Date | Value Date | Reference Number | Remarks | Credit | Debit | Available Balance(INR)` (credit first; the bank was identified from its narrations). Housing loan: `TXN Date | Description | Debit | Credit | Value Date | Balance`.
- **Values:** `DD/MM/YYYY` (retail 2022, corporate); `Month DD, YYYY` (2025, also with the space lost: `August04, 2025`) with `INR` before amounts; loan `DD-MON-YYYY`, sometimes with ` 00:00:00`.
- **Preamble read:** `Name:`, `Account Number:`, `Opening Balance`, `Closing Balance` (2022); summary `Opening Balance | Total Credits | Total Debits | Closing Balance` over its values (2025); `Account Statement for the period <date> to <date>` (corporate). `Current Ledger Balance` and `Current Available Balance` are not used.
- **Footer and skips:** the DICGC insurance line, `Page No :- <n> of <m>` and `Statement generated on …` are skipped; `Unless the constituent notifies…`, `This is a computer generated statement and requires no signature.` and `***End Of Report***` end the table; loan `Opening Balance` taken, `Totals` skipped.
- **Narrations:** `DEPOSIT,UPI/CR/<RRN>/<NAME>/<PSP>/<VPA>/<NOTE>`, `WTHDRL,UPI/DR/<RRN>/…`, `NEFT DR-<UTR>-BANDHAN BANK-<BENEFICIARY BANK>-<NAME>`, `RTGS DR-BDBLR<REF>-<NAME>`, `RTGS CR-<REMITTER BANK>-<NAME>-<UTR>`. Outgoing RTGS UTRs start `BDBLR`.
- Channels: net banking, app, e-statement, corporate and loan PDFs; Tally Excel. **Sources:** samples; Tally.

### Karnataka Bank (`karnataka`)

- **Header (V-oss):** `Date | Particulars | Chq. No. | Withdrawals | Deposits | Balance` (JasperReports PDF, report `rAcStatement`).
- **Preamble read:** `Statement for A/c <ACCNO> Between <DD-MM-YYYY> and <DD-MM-YYYY>` (account and period), `Name`. The `Closing Balance` row is taken. Dates and narrations not collected.
- **Quirks:** the preamble matches TMB Layout A, but the column words match TMB 2017, Bank of Baroda branch and SIB, so the IFSC or name decides. Channels: PDF; Tally Excel. **Sources:** Config; Tally.

## 6. Standard formats

These are read by content, whatever the extension, and do not need a bank preset. A BIC or IFSC inside the file names the bank.

### MT940 (`mt940.ts`)

Who sends it: corporate and cash-management customers. Tally imports MT940 for Kotak, Yes Bank, Federal and the former Corporation Bank (now Union); HDFC and ICICI offer it through corporate channels (vendor reports); SBI lists `MT940 Download [Corporate]` on its YONO Business API hub (https://apihub.yonobusiness.sbi/doc). Expect it rarely from retail PSU accounts. HSBC India's field changes show the Indian form: https://connect-content.us.hsbc.com/hsbc_pcm/onetime/2023/July/23_in_data_location_epr.html .

A file is MT940 when its first part has a `:20:` line and a `:25:` line, and a `:60F:`, `:60M:` or `:61:` line follows. Made-up example:

```
:20:STMT0001
:25:HDFC0001234/000000001234
:28C:00001/001
:60F:C250401INR100000,00
:61:2504020402C25000,00NTRFNONREF//HDFCN52025040212345678
:86:NEFT CR-HDFC0001234-SAMPLE STORES-UTR HDFCN52025040212345678
:62F:C250430INR125000,00
```

- SWIFT envelopes (`{1:…}{2:…}{4:` … `-}`) are stripped; the sender's BIC from block 1 or 2 names the bank.
- `:25:` or `:25P:` is the account; `IFSC/account` is split into the two. A file that bundles several accounts keeps the first account's messages and warns. `:28C:`, `:64:`, `:65:` and statement-level `:86:` are ignored; messages are read in file order.
- `:61:` is `YYMMDD[MMDD]` + mark + optional funds letter + amount (comma decimal) + `N`/`S`/`F` type + customer reference + optional `//bank reference` + optional supplementary line. Marks: `C`, `D`, `RC` (reversed credit: money out), `RD` (reversed debit: money in), also `EC`/`ED`. The entry date takes the value date's year, moved by one only across December and January. The reference is the customer reference unless it is `NONREF`, else the bank reference.
- The `:86:` right after a `:61:` is its narration; its 65-character lines are joined with spaces, plus a copy joined without them so a UTR cut across lines is still found. Without `:86:` the narration is the supplementary details, reference and type code.
- The first `:60F:`/`:60M:` is the opening balance and the last `:62F:`/`:62M:` the closing one (a `:62F:` date ends the period). All messages are read as one run in file order; running balances are worked from the opening. An unreadable `:61:` is left out with a warning; `:20:` with no `:61:` is `no_transactions`.

### CAMT.053 (`camt053.ts`)

ISO 20022 statements come from global banks in India and private banks' host-to-host channels; no PSU bank was found offering them. Any `camt.053.001.NN` is read by local element name, and `camt.052` reports and `camt.054` notifications the same way. A file that declares a DTD or entity is refused (`unreadable`).

- Account `Acct/Id/IBAN` or `Acct/Id/Othr/Id`; holder `Acct/Ownr/Nm`; currency `Acct/Ccy`; BIC `Acct/Svcr/FinInstnId/BICFI` (or `BIC`); IFSC from `ClrSysMmbId/MmbId` when IFSC-shaped; period `FrToDt/FrDtTm` of the first statement to `ToDtTm` of the last.
- Opening: the `Bal` of type `OPBD` or `PRCD` in the first statement. Closing: `CLBD` in the last. Amounts are positive; `CdtDbtInd` gives the side.
- Entries: booked only (`Sts` `BOOK`; an entry with no status is kept). Date `BookgDt`, else `ValDt`. Narration: `AddtlNtryInf`, `RmtInf/Ustrd` and `AddtlTxInf` of the first `TxDtls`, else the counterparty, else `BkTxCd/Prtry/Cd`. Counterparty `RltdPties/Cdtr` on a debit, `Dbtr` on a credit (`Nm` or `Pty/Nm`). `RvslInd` is not read.
- Reference, first useful of: `Refs/ClrSysRef`, `TxId`, `EndToEndId`, entry `AcctSvcrRef`, `Refs/AcctSvcrRef`, `NtryRef` (`NOTPROVIDED`, `NONREF`, `NONE`, `N/A` skipped). As everywhere, a UTR in the narration wins over the reference (section 7).

### OFX and QFX (`ofx.ts`)

No Indian bank was found exporting OFX from net banking; expect files from converters and personal-finance apps. SGML (OFX 1.x, leaf tags left open) and XML (OFX 2.x) are both read with patterns; QFX's `INTU.*` tags are ignored.

- `BANKACCTFROM` or `CCACCTFROM`: `ACCTID` is the account (masked); `BANKID` is used as the IFSC when IFSC-shaped. `CURDEF` is the currency; `FI/ORG` and `BANKID` feed bank detection. `DTSTART`/`DTEND` are the period.
- `LEDGERBAL/BALAMT` is the closing balance; the opening is worked back from the lines. A `DTASOF` earlier than the last line adds a warning.
- Each `STMTTRN`: date `DTPOSTED`, else `DTUSER` (first 8 digits). The sign of `TRNAMT` gives the side; `TRNTYPE` is used only as a narration of last resort. `TRNAMT` is a plain decimal (`-1500.00`); a decimal comma (`-1500,00`) and grouped thousands (`1,500.00`, `1,50,000.00`) also work. A zero or unreadable amount leaves the line out, with a warning. Narration `NAME` + `MEMO` (`MEMO` alone when it already holds `NAME`); reference `CHECKNUM`, else `REFNUM`; `FITID` is kept in the raw cells.

## 7. Narrations (`narration.ts`, `brands.ts`)

Each narration (upper-cased, underscores read as spaces, first 600 characters) gives a channel, a UTR, a counterparty with its VPA, and the counterparty's kind and brand. Parts are found by their shape, not their position, because every bank orders them differently.

### Channel

Rules run in this order; the first match wins:

1. `RBIS0GSTPMT` or `CPIN` anywhere: `tax`. A narration that starts `CHARGES`, `CHRGS` or `CHGS`: `charges`.
2. A rail word with a reference of 10 or more digits, a bank-prefixed reference or a VPA: that rail, even when the note says "fees".
3. Charges, then interest, then tax words. Then a bare rail word.
4. ATM, cheque, cash, card, transfer words; else `other`. An `other` line with a short cheque number in its own column is `cheque`.

| Channel | Words | Seen as |
|---|---|---|
| `upi` | `UPI`, `UPIAR`, `UPIAB`, `UPIADJ`, `BHIM` | `UPI/DR/<RRN>/<NAME>/<BANK4>/<VPA>/<NOTE>` (SBI, CUB, Bandhan); `UPI-<NAME>-<VPA>-<IFSC>-<RRN>-<NOTE>` (HDFC); `UPIAR/<RRN>/DR/<NAME>/…` (Union); `UPI:PAY:<RRN>/…` (DCB); `UPI IN/<RRN>/…` (Federal) |
| `imps` | `IMPS`, `IMPSAB`, `IMPSAR`, `MMT/IMPS`, `P2A` | `IMPS/P2A/<RRN>/…` (SBI); `IMPSAB/<RRN>/<NAME>/…` (Union); `IMPS-IN/<RRN>/…` (PNB) |
| `neft` | `NEFT`, a leading `NFT/` | `NEFT*<IFSC>*<UTR>*<NAME>*<REMARK>` (SBI); `NEFT CR-<IFSC>-<NAME>-…` (HDFC); `NEFT:<NAME> <UTR>` (Union); `NEFT_IN:<UTR>/<SEQ>/ <NAME>` (PNB); `NFT/<NAME>/<REF>/<BANK>` (Federal) |
| `rtgs` | `RTGS` | `RTGS-<UTR>-<NAME>` (BoB); `RTGS CR-<BANK>-<NAME>-<UTR>` (Bandhan) |
| `nach` | `NACH`, `ACH`, `ECS`, `ENACH`, `MANDATE`, `AUTOPAY`, `SI-` | `NACH-DR-<ENTITY>-<REF>` (DCB); `ACH D-…` (HDFC) |
| `charges` | `CHRG(S)`, `CHARGE(S)`, `CHG(S)`, `FEE(S)`, `AMC`, `SMS ALERT`, `CGST`/`SGST`/`IGST`, `MIN BAL`, `NON MAINT`, `PENAL`, `COMMISSION`, `ANNUAL FEE`, `CHQ BOOK`, `CASH HANDLING`, `INOPERATIVE` | `SMS CHRG FOR:…` (PNB); `CHRGS- SMS ALERT …` (IOB); `SMS_CHARGE_FOR_…` (IDBI); `MONTHLY MAINTENANCE CHARGES…` (CUB) |
| `interest` | `INT.PD`, `INT COLL`, `INT CR`, `INTEREST`, `SB INT`, `INT.:`, `INTT` | `<ACCNO>:Int.Pd:<from> to <to>` (Union, BoB, IOB); `INTT. <ACCNO>:…` (PNB); `CREDIT INTEREST` (SBI, CUB) |
| `tax` | `TDS`, `CBDT`, `CBIC`, `GSTN`, `CPIN`, `INCOME TAX`, `ADVANCE TAX`, `OLTAS`, `ITD`, `GST PAYMENT`/`PMT`/`CHALLAN`, `E-TAX`, `TIN-NSDL`, `TAX REFUND`, a PAN then `AY <year>` | `NEFT DR-RBIS0GSTPMT-GST-…` (HDFC); `INB OLTAS (Income Tax) - …` (SBI); `BY: <PAN>-AY2019-20-…` (IOB refund) |
| `atm` | `ATM`, `ATW`, `NWD`, `EAW`, `CASH WITHDRAWAL`, `CWDR`, `NFS` | `ATM/CASH/<TERMID>/<CARD>` (TMB); `TO ATM WDL:…` (CUB); `NFS/CASH WDL/…` (ICICI) |
| `cheque` | `CHQ`, `CHEQUE`, `CLG`, `CLEARING`, `CTS`, `INW`, `OUTW` | clearing lines |
| `cash` | `CASH`, `CSH`, `CDM`, `CASH DEP`, a leading `CS/` | `BY CASH`, `CS/<BR>/SELF` (TMB) |
| `card` | `POS`, `PCD`, `DEBIT CARD`, `CREDIT CARD`, `ECOM` (not `ECOM EXP…`), `VPS`, `MPS`, `VIN/`, `VSI/`, `VISA`, `MASTERCARD`, `RUPAY`, `CARD` | `TO POS:RR NO:<RRN>:…` (CUB); `POS Trn/ ID No. …` (SIB); `VIN/…`, `VSI/…` (ICICI) |
| `transfer` | `TRF`, `TRANSFER`, `TFR`, `FT`, `IFT`, `INB`, `INFT`, `MB`, `BIL`, `BILLPAY`, `TPT`, `SWEEP`, `OWN A/C`, `MOBFT`, `MBK`, `MBANK` | `MBank/<REF>/Trby<NAME>` (TMB) |

### UTR and RRN

| Reference | Shape |
|---|---|
| UPI and IMPS RRN | 12 digits. Since NPCI's OC-107 it is a plain sequence; never read a date from it. |
| NEFT UTR, old | 16 characters with no single structure; seen: `SBIN`/`SBIC` + 12 digits, `BARBQ` + 11, `PUNB` + letter + 11, `RBI` + 13 (government credits), `N` + 15. |
| NEFT UTR, new | 22: bank code + `N` + channel digit + `YYYYMMDD` + 8 digits (`HDFCN52024010112345678`, illustrative). Due by 31 Dec 2024; not yet seen in samples. |
| RTGS UTR | 22: bank code + `R` + channel digit + `YYYYMMDD` + 8 digits (`PUNBR…`, `SBINR…`, `CNRBR…` seen). |
| Cheque, NACH | 6-digit cheque number; NACH UMRN about 20 characters. |
| GST, direct tax | CPIN 14 digits, CIN 18 characters (CPIN + bank code); CRN 14 digits; OLTAS CIN 18 digits (BSR 7 + `DDMMYY` + serial 5). |

The parser takes, in order: a 12 to 22 character UTR-shaped token that is not an IFSC (not for UPI or IMPS lines); the first 12-digit token (not for cheques); for rails, any 12 to 22 digit token; the same on the compact copy of a wrapped narration; then the reference column, where a zero-padded RRN (`0000409112345678`) gives its last 12 digits for UPI and IMPS. The reference column is never used for cheque, cash or ATM lines, or when it says `TRANSFER`, `TRF` or `A/C` (SBI puts account numbers there). Sources: lexplosion.in (summary of NPCI OC-107 and OC-107A); https://adminfaq.mygate.com/articles/129701 (RBI circular on the 22-character NEFT UTR); rbi.org.in (RTGS FAQ); https://cbic-gst.gov.in/gst-payment-rules.html ; https://images.kotak.com/bank/mailers/2023/files/Kotak_Direct_Tax_FAQ.pdf .

### Counterparty and VPA

- VPA: the first `name@handle` part between separators (dash-separated narrations split on dashes too); web addresses are not VPAs. Kept lower-case.
- Name: the narration is split on `/`, `*`, `|`, `:`, `#` and dashes. Segments that are rail words, references, IFSCs, VPAs, masked accounts, bank names (`BANK`, `SMALL FINANCE`, bank codes such as `SBIN`, `HDFC`, `TMBL`) or app filler (`PAYMENT FROM PHONE`, `SENT USING …`, `NO REMARKS`) are dropped; TMB's `Trby` is cut off the name.
- The pick is the first name after an IFSC, else after the UTR, else the first; HDFC's `UPI-<name>-…` takes the first. Charges, interest, ATM, cash and tax lines get no counterparty.
- Kind: the brand's kind when a brand matches; else `bank` (charges, interest), `tax_authority` (tax), `person_or_business` (a name was found) or `unknown`.

### Brands (`brands.ts`)

Matched on the counterparty and the name segments, with VPAs and bank names already removed (so `@paytm` or `PAYTM PAYMENTS BANK` reads as a customer's handle or bank, not the gateway); on the whole narration for tax lines; and on the compact copy when a name wraps (`SHIP` / `ROCKET`).

| Kind | Code: words |
|---|---|
| `payment_gateway` | `razorpay`: RAZORPAY, RZP, RAZOR PAY. `cashfree`: CASHFREE, CASH FREE PAYMENTS, CFPL. `payu`: PAYU, PAYU PAYMENTS, PAYUBIZ, PAYU INDIA, PAYUMONEY. `paytm`: ONE97 COMMUNICATIONS, PAYTM PAYMENTS SERVICES, PPSL, PAYTM PAYOUTS, PAYTM PG, PAYTM MERCHANT SETTLEMENT. `phonepe`: PHONEPE followed by PRIVATE, PVT, LTD, LIMITED, PAYMENT GATEWAY, PG, SETTLEMENT or MERCHANT. `ccavenue`: CC AVENUE, INFIBEAM, AVENUES INDIA. `stripe`. `billdesk`: BILLDESK, INDIAIDEAS. `easebuzz`. |
| `courier_cod` | `delhivery`. `shiprocket`: SHIPROCKET, SHIP ROCKET, BIGFOOT RETAIL. `ecomexpress`: ECOM EXPRESS. `xpressbees`: XPRESSBEES, BUSYBEES LOGISTICS. `bluedart`: BLUE DART. `dtdc`. `shadowfax`. `ekart`: EKART, INSTAKART. |
| `marketplace` | `amazon`: AMAZON SELLER, ASSPL, AMAZON SELLER SERVICES. `flipkart`. `meesho`: MEESHO, FASHNEAR. `myntra`. `ajio`: AJIO, RELIANCE RETAIL. |
| `tax_authority` | `gst`: GST or GSTN near CPIN, CIN, CHALLAN, PAYMENT, PMT or DEPOSIT; CPIN; GSTN; CBIC; GOODS AND SERVICES TAX; GST PAYMENT; GST TAX; RBIS0GSTPMT. `tds`: TDS, CBDT, TIN-NSDL, PROTEAN, TCS before PAYMENT/CHALLAN/DEPOSIT. `income_tax`: INCOME TAX, ADVANCE TAX, SELF ASSESSMENT, OLTAS, ITD REF, ITDTAX, ITD, CPC REFUND, TAX REFUND, AY 20xx-xx. |
| `bank` | No brand code; charges and interest lines. |

Bare `AMAZON`, `PAYTM` and `PHONEPE` are not brands: they are usually a customer's UPI app, or Amazon Pay, a different company from Amazon Seller Services. `RELIANCE RETAIL` is also JioMart, so AJIO and JioMart cannot be told apart. `ECOM` alone is card e-commerce. Entity names: https://investor.meesho.com (Meesho, formerly Fashnear Technologies); https://www.flipkart.com/pages/oi (Flipkart Internet Private Limited); GST account `RBIS0GSTPMT`: https://github.com/razorpay/ifsc-api (`data/RBIS.json`); a real HDFC GST line: https://github.com/ratnakumarchukkapalli/dakshanirmaan .

### Matching settlements

Gateways and marketplaces pay out in bulk from an escrow (formerly nodal) account at a partner bank, by NEFT, IMPS or RTGS; Razorpay Smart Settlements send ₹5 lakh or more as one RTGS credit. The UTR comes from that bank, and the remitter name is often the escrow account's title, cut short by the statement. Payouts are net of fees, GST on fees, refunds, commission and tax deductions; Shiprocket may keep part of a COD remittance as shipping credit. **So match a credit on UTR + amount; the name or brand is only a hint.** Each platform publishes the UTR per payout: Razorpay (`utr` on the settlement, `settlement_utr` on recon rows, https://razorpay.com/docs/payments/settlements/), Cashfree (settlement recon report, https://docs.cashfree.com/docs/settlement-reconciliation-report), Shiprocket (Remittance Log), Flipkart (the "NEFT ID" in the payout statement), Meesho (search by UTR or NEFT number).

## 8. Generic fallback

Every table is read by the same column matcher (`columns.ts`); a signature only names the bank and the format. With no matching signature (no preset, or a layout not listed) the format is `generic-<kind>` (`generic-csv`, `generic-pdf`), and the bank can still be known from its IFSC or name. A header row needs a date column, an amount (debit and credit, or one amount column) and at least 3 known labels. Labels are compared after `normLabel` (section 1).

| Role | Exact labels |
|---|---|
| Date | `date`, `txn date`, `tran date`, `trans date`, `transaction date`, `txn dt`, `tran dt`, `post date`, `posting date`, `posted date`, `book date`, `booking date`, `entry date`, `date of transaction`, `transaction posted date`, `date (value date)` |
| Value date | `value date`, `value dt`, `value dat`, `val date`, `valuedate`, `val dt` |
| Description | `narration`, `naration`, `description`, `particulars`, `remarks`, `transaction remarks`, `transaction details`, `details`, `narrative`, `transaction description`, `transaction particulars`, `description/narration`, `account description`, `tran particulars`, `transaction narration`, `transaction reference` |
| Reference | `chq/ref no`, `chq no`, `chqno`, `chq`, `cheque no`, `cheque number`, `cheque id`, `cheque details`, `ref no`, `reference no`, `reference`, `ref no/cheque no`, `cheque/reference no`, `chq/ref number`, `utr`, `utr no`, `utr number`, `instrument no`, `instrument id`, `instr id`; `tran id`, `txn id`, `transaction id` only when no other reference column exists |
| Debit | `debit`, `debits`, `dr`, `withdrawal`, `withdrawals`, `withdrawal amt`, `withdrawal amount`, `debit amount`, `debit amt`, `dr amount`, `paid out` |
| Credit | `credit`, `credits`, `cr`, `deposit`, `deposits`, `deposit amt`, `deposit amount`, `credit amount`, `credit amt`, `cr amount`, `paid in` |
| Amount | `amount`, `amt`, `transaction amount`, `txn amount`, `tran amount`; a label naming both sides (`Withdrawal (Dr)/ Deposit (Cr)`); `debit/credit` when no other amount column exists |
| Balance | `balance`, `closing balance`, `running balance`, `available balance`, `bal`, and any label with the word `balance` or `bal` |
| Dr/Cr | `dr/cr`, `cr/dr`, `debit/credit`, `credit/debit`, `d/c`, `c/d`; also `type`, `txn type`, `tran type`, `transaction type`, `cr/dr indicator`. Each counts only when at least 80% of its values are Dr/Cr words; next to the amount it is the amount's side, next to the balance the balance's. |
| Currency | `currency`, `ccy` |

Other labels fall to word rules: `withdraw`, `debit`, `dr` → debit; `deposit`, `credit`, `cr` → credit; `chq`, `cheque`, `ref`, `utr`, `instrument` → reference; `narration`, `particular`, `description`, `remark`, `detail` → description; `date`, `dt` → date; `amount`, `amt` → amount. Anything else (`S.No`, `Branch Code`, `COD`, `Init. Br`, `Location`) is ignored.

## 9. Open items

Samples worth asking store owners for:

- **TMB:** an eConnect export after the DEH move (XLS or CSV), a DigiLobby XLS, an mBank PDF, a DEH-era e-statement, and an overdrawn branch statement (to confirm `Dr` on the balance).
- **RBL, AU, Equitas, UCO:** any statement in any format; none has a layout.
- **KVB:** the full CSV header (only `Transaction Date`, `Cheque No.`, `Description` and `Credit` are confirmed) and a PDF.
- **Indian Bank, Central Bank:** one file each to confirm the config layouts, including Indian Bank's date and amount style.
- **BoI:** a clean emailed-statement header (the current one is from a scan). **IDBI:** the 2026 e-statement header. **SIB:** current net banking exports.
- **Axis, Kotak:** a real CSV. **ICICI:** the detailed-statement XLS. **BoB:** the TXT download. **SBI:** a YONO Business CSV.
- **Any bank:** an MT940 with transaction-level `:86:`.
- **Settlements:** one credit each from Razorpay, Cashfree, PayU, Shiprocket, Delhivery, Amazon, Flipkart and Meesho on a PSU statement; none has been seen.
- **Tax:** a GST payment and an e-Pay Tax payment made through PSU net banking.
- **UTR:** a NEFT credit from 2025 on, to confirm the 22-character UTR in real narrations.
