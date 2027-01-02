# Graph Report - document-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 1716 nodes · 4970 edges · 92 communities (88 shown, 4 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 57 edges (avg confidence: 0.8)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e5604373`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- [[_COMMUNITY_Community 0|Community 0]]
- [[_COMMUNITY_Community 1|Community 1]]
- [[_COMMUNITY_Community 2|Community 2]]
- [[_COMMUNITY_Community 3|Community 3]]
- [[_COMMUNITY_Community 4|Community 4]]
- [[_COMMUNITY_Community 5|Community 5]]
- [[_COMMUNITY_Community 6|Community 6]]
- [[_COMMUNITY_Community 7|Community 7]]
- [[_COMMUNITY_Community 8|Community 8]]
- [[_COMMUNITY_Community 9|Community 9]]
- [[_COMMUNITY_Community 10|Community 10]]
- [[_COMMUNITY_Community 11|Community 11]]
- [[_COMMUNITY_Community 12|Community 12]]
- [[_COMMUNITY_Community 13|Community 13]]
- [[_COMMUNITY_Community 14|Community 14]]
- [[_COMMUNITY_Community 15|Community 15]]
- [[_COMMUNITY_Community 16|Community 16]]
- [[_COMMUNITY_Community 17|Community 17]]
- [[_COMMUNITY_Community 18|Community 18]]
- [[_COMMUNITY_Community 19|Community 19]]
- [[_COMMUNITY_Community 20|Community 20]]
- [[_COMMUNITY_Community 21|Community 21]]
- [[_COMMUNITY_Community 22|Community 22]]
- [[_COMMUNITY_Community 23|Community 23]]
- [[_COMMUNITY_Community 24|Community 24]]
- [[_COMMUNITY_Community 25|Community 25]]
- [[_COMMUNITY_Community 26|Community 26]]
- [[_COMMUNITY_Community 27|Community 27]]
- [[_COMMUNITY_Community 28|Community 28]]
- [[_COMMUNITY_Community 29|Community 29]]
- [[_COMMUNITY_Community 30|Community 30]]
- [[_COMMUNITY_Community 31|Community 31]]
- [[_COMMUNITY_Community 32|Community 32]]
- [[_COMMUNITY_Community 33|Community 33]]
- [[_COMMUNITY_Community 34|Community 34]]
- [[_COMMUNITY_Community 35|Community 35]]
- [[_COMMUNITY_Community 36|Community 36]]
- [[_COMMUNITY_Community 37|Community 37]]
- [[_COMMUNITY_Community 38|Community 38]]
- [[_COMMUNITY_Community 39|Community 39]]
- [[_COMMUNITY_Community 40|Community 40]]
- [[_COMMUNITY_Community 41|Community 41]]
- [[_COMMUNITY_Community 42|Community 42]]
- [[_COMMUNITY_Community 43|Community 43]]
- [[_COMMUNITY_Community 44|Community 44]]
- [[_COMMUNITY_Community 45|Community 45]]
- [[_COMMUNITY_Community 46|Community 46]]
- [[_COMMUNITY_Community 47|Community 47]]
- [[_COMMUNITY_Community 48|Community 48]]
- [[_COMMUNITY_Community 49|Community 49]]
- [[_COMMUNITY_Community 50|Community 50]]
- [[_COMMUNITY_Community 51|Community 51]]
- [[_COMMUNITY_Community 52|Community 52]]
- [[_COMMUNITY_Community 53|Community 53]]
- [[_COMMUNITY_Community 54|Community 54]]
- [[_COMMUNITY_Community 55|Community 55]]
- [[_COMMUNITY_Community 56|Community 56]]
- [[_COMMUNITY_Community 57|Community 57]]
- [[_COMMUNITY_Community 58|Community 58]]
- [[_COMMUNITY_Community 59|Community 59]]
- [[_COMMUNITY_Community 60|Community 60]]
- [[_COMMUNITY_Community 61|Community 61]]
- [[_COMMUNITY_Community 62|Community 62]]
- [[_COMMUNITY_Community 63|Community 63]]
- [[_COMMUNITY_Community 64|Community 64]]
- [[_COMMUNITY_Community 65|Community 65]]
- [[_COMMUNITY_Community 66|Community 66]]
- [[_COMMUNITY_Community 67|Community 67]]
- [[_COMMUNITY_Community 68|Community 68]]
- [[_COMMUNITY_Community 69|Community 69]]
- [[_COMMUNITY_Community 70|Community 70]]
- [[_COMMUNITY_Community 71|Community 71]]
- [[_COMMUNITY_Community 72|Community 72]]
- [[_COMMUNITY_Community 73|Community 73]]
- [[_COMMUNITY_Community 74|Community 74]]
- [[_COMMUNITY_Community 75|Community 75]]
- [[_COMMUNITY_Community 76|Community 76]]
- [[_COMMUNITY_Community 77|Community 77]]
- [[_COMMUNITY_Community 78|Community 78]]
- [[_COMMUNITY_Community 79|Community 79]]
- [[_COMMUNITY_Community 80|Community 80]]
- [[_COMMUNITY_Community 81|Community 81]]
- [[_COMMUNITY_Community 82|Community 82]]
- [[_COMMUNITY_Community 83|Community 83]]
- [[_COMMUNITY_Community 84|Community 84]]
- [[_COMMUNITY_Community 85|Community 85]]
- [[_COMMUNITY_Community 87|Community 87]]
- [[_COMMUNITY_Community 88|Community 88]]
- [[_COMMUNITY_Community 89|Community 89]]
- [[_COMMUNITY_Community 90|Community 90]]
- [[_COMMUNITY_Community 91|Community 91]]

## God Nodes (most connected - your core abstractions)
1. `queryOne()` - 80 edges
2. `hasScope()` - 78 edges
3. `authenticateAdmin()` - 77 edges
4. `getStoreRegion()` - 70 edges
5. `queryMany()` - 62 edges
6. `withTransaction()` - 57 edges
7. `NextRequest` - 51 edges
8. `NextResponse` - 45 edges
9. `draftLockResponse()` - 34 edges
10. `INDIA_REGION` - 33 edges

## Surprising Connections (you probably didn't know these)
- `recipient()` --calls--> `getTranslator()`  [INFERRED]
  document-service/src/lib/mail.ts → infra/shared/i18n/src/load.ts
- `auth()` --calls--> `signServiceToken()`  [INFERRED]
  document-service/test/api/harness.ts → infra/shared/service-auth/src/index.ts
- `renderDocument()` --calls--> `drawableLocale()`  [INFERRED]
  document-service/src/designs/index.tsx → infra/shared/i18n/src/pdf-fonts.ts
- `renderDocument()` --calls--> `scriptFonts()`  [INFERRED]
  document-service/src/designs/index.tsx → infra/shared/i18n/src/pdf-fonts.ts
- `renderDocument()` --calls--> `scriptsIn()`  [INFERRED]
  document-service/src/designs/index.tsx → infra/shared/i18n/src/pdf-fonts.ts

## Import Cycles
- 3-file cycle: `document-service/src/lib/invoice-pdf.ts -> document-service/src/lib/quotation-line.ts -> document-service/src/lib/quotation-pdf.ts -> document-service/src/lib/invoice-pdf.ts`

## Communities (92 total, 4 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.07
Nodes (66): draft(), generate(), idOf(), number(), refusal(), BUSINESS_HOST_PLANS, businessBaseUrlAsync(), currentAdminBaseUrlAsync() (+58 more)

### Community 1 - "Community 1"
Cohesion: 0.04
Nodes (36): app, bulkJob(), db, dbReady, FastifyRequest, port, isSupportedStoreCurrency(), appFromHost() (+28 more)

### Community 2 - "Community 2"
Cohesion: 0.09
Nodes (45): adminClaims, mockCanDiscard, mockCloseLock, mockDraftLockResponse, mockQueryOne, mockWithDraftWrite, mockWithTx, noScopeClaims (+37 more)

### Community 3 - "Community 3"
Cohesion: 0.08
Nodes (36): DESIGNS, renderDocument(), resolveDesign(), columns(), buyer, buyerAbroad, items, PRICES_ABROAD (+28 more)

### Community 4 - "Community 4"
Cohesion: 0.19
Nodes (28): A4, AmountWords(), Body(), Col, Doc(), Footer(), hex(), ItemsTable() (+20 more)

### Community 5 - "Community 5"
Cohesion: 0.08
Nodes (34): adminClaims, mockAcquireLock, mockIsDraftLockError, mockLockNewDraft, mockQueryOne, mockWithTx, noScopeClaims, ORIGINAL (+26 more)

### Community 6 - "Community 6"
Cohesion: 0.17
Nodes (33): PATCH(), POST(), PATCH(), moneyCode(), roundsAsRupees(), roundStoreLine(), roundStoreMoney(), billingOf() (+25 more)

### Community 7 - "Community 7"
Cohesion: 0.11
Nodes (29): buyerName(), buyerTaxId(), INVOICES_ENTITY, PURCHASE_ORDERS_ENTITY, QUOTATIONS_ENTITY, GET(), lockBadges(), draftQuotationLineSchema (+21 more)

### Community 8 - "Community 8"
Cohesion: 0.15
Nodes (27): ABROAD_PAYMENT_MODES, cashSaleSchema, HeldBillGoneError, POST(), VALID_PAYMENT_MODES, POST(), findDigitalProductIds(), announceLock() (+19 more)

### Community 9 - "Community 9"
Cohesion: 0.08
Nodes (28): enquiryQuoted(), assertCompleteLines(), BillTo, billToSchema, draftInvoiceLineSchema, editInvoiceSchema, formatShortfall(), incompleteLineError() (+20 more)

### Community 10 - "Community 10"
Cohesion: 0.12
Nodes (31): purchaseOrderLines(), assertUnitChangeAllowed(), buildId(), changedUnitFields(), generateLotNumber(), generateSerialNumber(), generateSerialRun(), idPrefix() (+23 more)

### Community 11 - "Community 11"
Cohesion: 0.10
Nodes (26): admin, mockAuth, mockHasScope, mockQueryOne, mockWithTransaction, params, deductStockForLines(), Client (+18 more)

### Community 12 - "Community 12"
Cohesion: 0.12
Nodes (25): BatchAssignment, deductInTx(), deductItems(), DeductOptions, deductPerishable(), deductPlain(), deductSerialized(), deleteBatchIfEmpty() (+17 more)

### Community 13 - "Community 13"
Cohesion: 0.13
Nodes (25): isFontKey(), isHexColor(), Branding, bad(), CallBranding, EMPTY, fetchLogo(), getSettings() (+17 more)

### Community 14 - "Community 14"
Cohesion: 0.11
Nodes (23): address, correctedAt(), addressOf(), invoiceAddressesOf(), invoiceLineOf(), invoiceOrderOf(), num(), placeOfSupplyBlock() (+15 more)

### Community 15 - "Community 15"
Cohesion: 0.12
Nodes (23): round2(), deriveStockStatus(), getInventorySync(), getStockLedger(), getStockValuation(), recomputeStockStatusForProduct(), ReferenceType, StockStatus (+15 more)

### Community 16 - "Community 16"
Cohesion: 0.08
Nodes (18): adminClaims, mockCanDiscard, mockCloseLock, mockDraftLockResponse, mockQueryOne, mockWithDraftWrite, mockWithTx, noScopeClaims (+10 more)

### Community 17 - "Community 17"
Cohesion: 0.07
Nodes (30): dependencies, archiver, @aws-sdk/client-s3, @aws-sdk/client-secrets-manager, @aws-sdk/s3-request-presigner, fastify, @fastify/rate-limit, @jeffi/api-contracts (+22 more)

### Community 18 - "Community 18"
Cohesion: 0.11
Nodes (28): mockGetClient, mockQuery, mockQueryMany, mockQueryOne, buildDisplayCode(), createLocation(), createWarehouse(), deleteLocation() (+20 more)

### Community 19 - "Community 19"
Cohesion: 0.13
Nodes (23): addDocument(), loadShipments(), localeDir(), googleTagId(), gtagHeadSnippet(), PO_SHIPMENT_LIMITS, sniffPoDocument(), CSS (+15 more)

### Community 20 - "Community 20"
Cohesion: 0.10
Nodes (21): BusinessValues, cache, cacheKey(), DEFAULTS, FeatureFlags, getSiteControls(), getStorefrontContent(), identityDefaults() (+13 more)

### Community 21 - "Community 21"
Cohesion: 0.09
Nodes (19): Actor, documentHeaders(), event(), Fail, FIELDS, loadShipment(), PoRow, PoShipment (+11 more)

### Community 22 - "Community 22"
Cohesion: 0.11
Nodes (14): ADMIN, VALID_BODY, ADMIN, DRAFT_ORDER, VALID_PATCH_BODY, admin, mockAuth, mockHasScope (+6 more)

### Community 23 - "Community 23"
Cohesion: 0.11
Nodes (14): stored, auth(), bulk, dbClient, docRow(), PDF, pool, region (+6 more)

### Community 24 - "Community 24"
Cohesion: 0.10
Nodes (23): dir, f(), FONT_KEYS, FONT_PAIRINGS, registerFonts(), registerScriptFonts(), scripts, BY_KEY (+15 more)

### Community 25 - "Community 25"
Cohesion: 0.19
Nodes (20): GET(), POST(), UNDER_WAY, businessBuyer, loadAddonRows(), withAddonLines(), assignInvoiceNumber(), correctedAtSql() (+12 more)

### Community 26 - "Community 26"
Cohesion: 0.23
Nodes (22): accountWord(), chargesGst(), DocumentRegion, pageDay(), paymentModeText(), ReceiptBusinessSettings, ltrText(), addressLine() (+14 more)

### Community 27 - "Community 27"
Cohesion: 0.15
Nodes (20): PoMailLine, holds(), num(), PoAmounts, poInterState(), poLineName(), poLineNet(), poLineUnits() (+12 more)

### Community 28 - "Community 28"
Cohesion: 0.14
Nodes (18): amountInWords(), buildModel(), fmtDate(), moneyIn(), ONES, party(), TENS, three() (+10 more)

### Community 29 - "Community 29"
Cohesion: 0.16
Nodes (17): exportAmounts(), exportParticulars(), exportValue(), InvoiceExport, invoiceExportOf(), buildQRBuffer(), drawRect(), fetchImage() (+9 more)

### Community 30 - "Community 30"
Cohesion: 0.20
Nodes (13): POST(), documentUrl(), lockedByOther(), mailFailure(), mailOutcome(), Sent, marketplaceRefusal(), mailSentPurchaseOrder() (+5 more)

### Community 31 - "Community 31"
Cohesion: 0.13
Nodes (12): whatsappDigitsOf(), whatsappLine(), quotationPaperLine(), soldUnitRate(), QuotationBusiness, QuotationData, QuotationItem, numberTagFor() (+4 more)

### Community 32 - "Community 32"
Cohesion: 0.17
Nodes (17): TenantContext, localeColumns(), slugFromHost(), orderAddressJoinSql(), orderAddressSql(), resolveTenantFromHost(), businessSettings(), loadInvoice() (+9 more)

### Community 33 - "Community 33"
Cohesion: 0.25
Nodes (15): generateInvoicePDF(), inDocumentLanguage(), generatePurchaseOrderPDF(), generateQuotationPDF(), generateReceiptPDF(), documentLocale(), drawableLocale(), scriptFonts() (+7 more)

### Community 34 - "Community 34"
Cohesion: 0.15
Nodes (12): ADMIN, MOCK_ORDER, PARAMS, USER, checkLineStock(), InsufficientStockError, readAvailableStock(), buildShortfall() (+4 more)

### Community 35 - "Community 35"
Cohesion: 0.18
Nodes (14): ADMIN, params, FileFacts, storeDisposition(), storeFileName(), GET(), GET(), contentDisposition() (+6 more)

### Community 36 - "Community 36"
Cohesion: 0.17
Nodes (14): moveLines(), PricedInvoiceLine, Db, dropLines(), IN_USE, Item, matchLines(), sameItem() (+6 more)

### Community 37 - "Community 37"
Cohesion: 0.16
Nodes (14): input, job, reader, writer, addStatus(), Ctx, feed(), late() (+6 more)

### Community 38 - "Community 38"
Cohesion: 0.18
Nodes (12): columnDay(), companyBehind(), dayAtNoon(), documentDay(), MONTHS, tallyDate(), MODE_KEYS, fittedSize() (+4 more)

### Community 39 - "Community 39"
Cohesion: 0.12
Nodes (13): admin, mockAuth, mockGetClient, mockHasScope, mockLogStock, mockParseBody, mockPO, mockQueryMany (+5 more)

### Community 40 - "Community 40"
Cohesion: 0.12
Nodes (11): ADMIN, draftQt, finalQt, mockAuth, mockHasScope, mockQuery, mockQueryMany, mockQueryOne (+3 more)

### Community 41 - "Community 41"
Cohesion: 0.21
Nodes (16): supplierSerial(), markReceived(), adjustStock(), getOrCreateOpenShelf(), lockStock(), moveStock(), syncPerishableStock(), billDueDate() (+8 more)

### Community 42 - "Community 42"
Cohesion: 0.23
Nodes (12): CARD_GATEWAYS, firstGateway(), gatewayMethodName(), invoiceDispatch, manualMethodName(), PaidHow, PAYMENT_TERMS, paymentTermsKey() (+4 more)

### Community 43 - "Community 43"
Cohesion: 0.39
Nodes (14): saveShipment(), bad(), cancel(), Ctx, GET(), ids(), open(), paper() (+6 more)

### Community 44 - "Community 44"
Cohesion: 0.17
Nodes (13): lineGstRate(), MONTHS, quoteNumberPrefix(), tenantRegion(), tenantRegions, cp, DE, sc (+5 more)

### Community 45 - "Community 45"
Cohesion: 0.18
Nodes (8): adminRoutes(), runWithTenant(), Handler, mount(), app, lookupTenantContextByIdMock, runAsPlatformMock, runWithTenantMock

### Community 46 - "Community 46"
Cohesion: 0.14
Nodes (10): ADMIN, confirmedOrder, draftOrder, mockAuth, mockGenerateInvoice, mockHasScope, mockQueryOne, mockSendEmail (+2 more)

### Community 47 - "Community 47"
Cohesion: 0.14
Nodes (11): mockCalculateGST, mockGenerateInvoiceNumber, mockGenerateInvoicePDF, mockGetFinancialYear, mockIsInterState, mockOrder, mockOrderItem, mockQueryMany (+3 more)

### Community 48 - "Community 48"
Cohesion: 0.15
Nodes (9): asStore(), db, L1, L2, mails, notices(), PO, store (+1 more)

### Community 49 - "Community 49"
Cohesion: 0.23
Nodes (10): hiddenByStore(), invoicePoweredBy(), invoicePoweredByHref(), planOf(), PoweredByLine, resolveLine(), showPoweredBy(), cp (+2 more)

### Community 50 - "Community 50"
Cohesion: 0.15
Nodes (11): adminClaims, mockAcquireLock, mockAnnounceLock, mockAssertHolder, mockCanDiscard, mockCloseLock, mockDraftLockResponse, mockQueryOne (+3 more)

### Community 51 - "Community 51"
Cohesion: 0.17
Nodes (8): ReceiptItem, ReceiptOrder, business, DE, item, order, baseOrder, business

### Community 52 - "Community 52"
Cohesion: 0.18
Nodes (8): ADMIN, ClientOpts, DRAFT, makeClient(), OFFLINE_ORDER, params, useClient(), VALID_BODY

### Community 53 - "Community 53"
Cohesion: 0.17
Nodes (12): devDependencies, tailwindcss, @types/node, @types/pdfkit, @types/pg, @types/qrcode, @types/react, @types/react-dom (+4 more)

### Community 54 - "Community 54"
Cohesion: 0.21
Nodes (6): drawTaxTable(), lineRateLabels(), taxTable(), taxLineName(), paperTax, TaxLine

### Community 55 - "Community 55"
Cohesion: 0.18
Nodes (9): adminPayload, mockAuth, mockGeneratePDF, mockHasScope, mockQueryMany, mockQueryOne, sampleItems, sampleQuotation (+1 more)

### Community 56 - "Community 56"
Cohesion: 0.29
Nodes (6): canHoldVaultFiles(), isDigitalProduct(), hashOf(), nameTranslations(), fonts, queryMany()

### Community 57 - "Community 57"
Cohesion: 0.29
Nodes (9): PO_SHIPPABLE, poLeftToShip(), formFrom(), FormLine, PoShipmentForm(), Props, ShipForm, PoShipments() (+1 more)

### Community 58 - "Community 58"
Cohesion: 0.18
Nodes (8): baseSettings, DE, deSettings, INDIAN, JP, oneItem, render(), renderIn()

### Community 59 - "Community 59"
Cohesion: 0.20
Nodes (8): adminPayload, mockAuth, mockHasScope, mockQueryMany, mockQueryOne, mockSendPOEmail, sampleItems, samplePO

### Community 60 - "Community 60"
Cohesion: 0.20
Nodes (8): admin, mockAuth, mockHasScope, mockQueryMany, mockQueryOne, params, sampleItems, sampleOrder

### Community 61 - "Community 61"
Cohesion: 0.33
Nodes (8): calculateGST(), generateInvoiceNumber(), getFinancialYear(), getNextInvoiceSequence(), getStateCode(), GSTBreakdown, isInterState(), STATE_CODES

### Community 62 - "Community 62"
Cohesion: 0.27
Nodes (9): numberDb, storeInvoiceNumber(), NumberDb, readNumberSettings(), activeFormat(), customNumber(), invoiceNumberFrom(), EntryFacts (+1 more)

### Community 63 - "Community 63"
Cohesion: 0.44
Nodes (8): applyDiscount(), lineItemExGst(), lineItemFromMrpIncl(), lineItemInclGst(), mrpDiscountPct(), pickUnitPrice(), resolveLineUnitPrice(), stackDiscounts()

### Community 64 - "Community 64"
Cohesion: 0.22
Nodes (7): admin, mockAuth, mockHasScope, mockQueryOne, mockSendEmail, params, sampleQuotation

### Community 65 - "Community 65"
Cohesion: 0.42
Nodes (7): formatDate(), formatDob(), formatINR(), humanizeLabel(), isValidDob(), normalizeDob(), numberToWords()

### Community 66 - "Community 66"
Cohesion: 0.25
Nodes (6): cancelShipment(), readShipmentInput(), client, input(), PDF, poShipmentErrors()

### Community 67 - "Community 67"
Cohesion: 0.22
Nodes (7): baseSettings, DE, deSettings, INDIAN, JP, render(), renderIn()

### Community 68 - "Community 68"
Cohesion: 0.22
Nodes (7): baseSettings, DE, deSettings, INDIAN, JP, render(), renderIn()

### Community 69 - "Community 69"
Cohesion: 0.25
Nodes (6): adminClaims, DE, mockLockBadges, mockQueryMany, mockQueryOne, noScopeClaims

### Community 70 - "Community 70"
Cohesion: 0.25
Nodes (6): adminPayload, mockAuth, mockHasScope, mockQueryOne, mockSendEmail, sampleOrder

### Community 71 - "Community 71"
Cohesion: 0.25
Nodes (6): adminPayload, mockAuth, mockHasScope, mockQueryMany, mockQueryOne, sampleInvoices

### Community 72 - "Community 72"
Cohesion: 0.25
Nodes (4): ADMIN, FINAL_QUOTATION, flags, QUOT_ITEMS

### Community 73 - "Community 73"
Cohesion: 0.25
Nodes (8): scripts, build:css, build:thumbnails, dev, predev, start, test, typecheck

### Community 74 - "Community 74"
Cohesion: 0.29
Nodes (4): ADMIN, FINAL_QUOTATION, PARAMS, Q_ITEM

### Community 75 - "Community 75"
Cohesion: 0.29
Nodes (3): ADMIN, FINAL_QUOTATION, QUOT_ITEMS

### Community 76 - "Community 76"
Cohesion: 0.29
Nodes (4): FULFILLED_SQL, FULFILLED_STATUSES, FulfilledStatus, SETTLED_AT_SQL

### Community 77 - "Community 77"
Cohesion: 0.29
Nodes (5): InvoiceBuyerAddress, mockBusiness, mockBuyer, mockItems, mockOrder

### Community 78 - "Community 78"
Cohesion: 0.29
Nodes (5): getSignedUrlMock, mkdirMock, readFileMock, sendMock, writeFileMock

### Community 79 - "Community 79"
Cohesion: 0.33
Nodes (4): ADMIN, BASE, PARAMS, USER

### Community 80 - "Community 80"
Cohesion: 0.33
Nodes (4): ADMIN, BASE, PARAMS, USER

### Community 81 - "Community 81"
Cohesion: 0.33
Nodes (4): ADMIN, MOCK_ORDER, PARAMS, USER

### Community 82 - "Community 82"
Cohesion: 0.33
Nodes (4): admin, mockAuth, mockHasScope, mockQueryMany

### Community 83 - "Community 83"
Cohesion: 0.33
Nodes (5): license, name, private, type, version

### Community 84 - "Community 84"
Cohesion: 0.33
Nodes (5): compilerOptions, jsx, exclude, extends, include

### Community 85 - "Community 85"
Cohesion: 0.73
Nodes (4): fmtQty(), moneyInputValue(), qtyInputValue(), round3()

### Community 87 - "Community 87"
Cohesion: 0.40
Nodes (4): How they run, Migrations, Removing one, Writing one

## Knowledge Gaps
- **553 isolated node(s):** `admin`, `mockAuth`, `mockGetClient`, `mockHasScope`, `mockLogStock` (+548 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `queryOne()` connect `Community 42` to `Community 0`, `Community 2`, `Community 5`, `Community 6`, `Community 7`, `Community 8`, `Community 9`, `Community 15`, `Community 16`, `Community 18`, `Community 19`, `Community 21`, `Community 25`, `Community 30`, `Community 32`, `Community 33`, `Community 35`, `Community 37`, `Community 41`, `Community 43`, `Community 48`, `Community 49`, `Community 50`, `Community 56`, `Community 66`, `Community 69`?**
  _High betweenness centrality (0.076) - this node is a cross-community bridge._
- **Why does `INDIA_REGION` connect `Community 31` to `Community 0`, `Community 3`, `Community 16`, `Community 19`, `Community 20`, `Community 22`, `Community 23`, `Community 25`, `Community 26`, `Community 27`, `Community 28`, `Community 29`, `Community 32`, `Community 33`, `Community 35`, `Community 37`, `Community 38`, `Community 42`, `Community 44`, `Community 47`, `Community 52`, `Community 69`?**
  _High betweenness centrality (0.050) - this node is a cross-community bridge._
- **Why does `withTransaction()` connect `Community 8` to `Community 0`, `Community 2`, `Community 34`, `Community 66`, `Community 5`, `Community 6`, `Community 37`, `Community 7`, `Community 9`, `Community 43`, `Community 12`, `Community 16`, `Community 50`, `Community 18`, `Community 21`, `Community 25`, `Community 30`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._
- **What connects `admin`, `mockAuth`, `mockGetClient` to the rest of the system?**
  _553 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.06834733893557422 - nodes in this community are weakly interconnected._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.04295220810647308 - nodes in this community are weakly interconnected._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.0936408106219427 - nodes in this community are weakly interconnected._