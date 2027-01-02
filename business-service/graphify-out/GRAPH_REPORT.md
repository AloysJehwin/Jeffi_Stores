# Graph Report - business-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 696 nodes · 1208 edges · 70 communities (53 shown, 17 thin omitted)
- Extraction: 91% EXTRACTED · 9% INFERRED · 0% AMBIGUOUS · INFERRED: 114 edges (avg confidence: 0.8)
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
- [[_COMMUNITY_Community 48|Community 48]]
- [[_COMMUNITY_Community 49|Community 49]]
- [[_COMMUNITY_Community 50|Community 50]]
- [[_COMMUNITY_Community 52|Community 52]]
- [[_COMMUNITY_Community 59|Community 59]]
- [[_COMMUNITY_Community 60|Community 60]]
- [[_COMMUNITY_Community 61|Community 61]]
- [[_COMMUNITY_Community 67|Community 67]]

## God Nodes (most connected - your core abstractions)
1. `bp()` - 51 edges
2. `useAuth()` - 16 edges
3. `useStoreFormatters()` - 14 edges
4. `BusinessOrderDetailPage()` - 13 edges
5. `getProducts()` - 13 edges
6. `UseState` - 12 edges
7. `queryMany()` - 12 edges
8. `CheckoutPage()` - 11 edges
9. `useStoreIsIndia()` - 11 edges
10. `getTranslations()` - 11 edges

## Surprising Connections (you probably didn't know these)
- `BusinessAboutPage()` --calls--> `bp()`  [INFERRED]
  business-service/src/app/(business)/business/about/page.tsx → infra/shared/store-core/src/lib/shared/business-path.ts
- `BusinessHomePage()` --calls--> `businessHomeQuery()`  [INFERRED]
  business-service/src/app/(business)/business/(home)/page.tsx → infra/shared/store-core/src/components/visitor/home/business/business-home.ts
- `generateMetadata()` --calls--> `getTranslations()`  [INFERRED]
  business-service/src/app/(business)/business/not-found.tsx → mobile-service/client/src/i18n/index.tsx
- `AccountPage()` --calls--> `tc`  [INFERRED]
  business-service/src/app/(business)/business/account/(home)/page.tsx → infra/shared/store-core/tests/lib/filters/wallet-entity.test.ts
- `AccountPage()` --calls--> `useStoreFormatters()`  [INFERRED]
  business-service/src/app/(business)/business/account/(home)/page.tsx → infra/shared/store-core/src/hooks/useStoreFormatters.ts

## Import Cycles
- 1-file cycle: `business-service/src/instrumentation.ts -> business-service/src/instrumentation.ts`
- 1-file cycle: `business-service/src/middleware.ts -> business-service/src/middleware.ts`

## Communities (70 total, 17 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.06
Nodes (19): BusinessAboutPage(), verifyBusinessToken(), businessHomeQuery(), generateMetadata(), MyQuotesPage(), generateMetadata(), getAuthUser(), getStoreIdentity() (+11 more)

### Community 1 - "Community 1"
Cohesion: 0.07
Nodes (18): buildProductJsonLd(), deduplicateByNameStem(), generateMetadata(), getProductBySlug, getProductRowBySlug(), getRelatedProducts(), nameStem(), ProductDetailPage() (+10 more)

### Community 2 - "Community 2"
Cohesion: 0.10
Nodes (20): buildProductFilterClauses(), getFilterFacets(), getOfferBySlug(), listFilterOffers(), positiveInt(), productOrderBy(), productSortSql(), publicProducts() (+12 more)

### Community 3 - "Community 3"
Cohesion: 0.10
Nodes (12): BusinessNotFound(), generateMetadata(), NotFound(), buildListingModel(), BusinessCatalogPage(), cards(), m, page() (+4 more)

### Community 4 - "Community 4"
Cohesion: 0.10
Nodes (12): BankTransferPage(), PH, ManualPayPage(), PH, UpiCheckoutPage(), UpiReturnPage(), useCart(), PH (+4 more)

### Community 5 - "Community 5"
Cohesion: 0.08
Nodes (11): KNOWN_STATUSES, applyDiscount(), EDITABLE_STATUSES, LinkedOrder, RFQ, RFQItem, RFQItemEdit, RFQMessage (+3 more)

### Community 6 - "Community 6"
Cohesion: 0.10
Nodes (13): isDigitalLine(), TotalBarRow(), AppliedCoupon, CartLine, countFactor(), inclusivePiece(), isCustomQtyLine(), regularPrice() (+5 more)

### Community 7 - "Community 7"
Cohesion: 0.09
Nodes (3): GoogleOAuthResult, addressFormat, POINTS

### Community 8 - "Community 8"
Cohesion: 0.10
Nodes (10): KNOWN_STATUSES, CANCELLABLE_STATUSES, CONTINUOUS_UNITS, KNOWN_PAYMENT_STATUSES, OrderDetails, OrderItem, PH, AddressChangeInfo (+2 more)

### Community 9 - "Community 9"
Cohesion: 0.11
Nodes (11): getCategoryBySlug(), round2(), ProductSortQuery, ownerRibbon(), CATEGORY, localizeOne(), PRODUCT_CARD, storeSlug() (+3 more)

### Community 10 - "Community 10"
Cohesion: 0.10
Nodes (8): useConfirm(), Image, KNOWN_STATUSES, Order, OrderItem, addressCountry(), countryLine(), localityLine()

### Community 11 - "Community 11"
Cohesion: 0.10
Nodes (8): ResolvedAddon, UPI_HEADERS, roundStoreLine(), PaymentChoice, watchBankTransfer(), razorpayDisplayConfig, useUpiPayment, AddonLineList()

### Community 12 - "Community 12"
Cohesion: 0.21
Nodes (11): CATEGORY_COLORS, getSubcategories(), BusinessCategoriesPage(), getAllCategories(), getCategoryProductCounts(), contentLocaleForRequest(), localizeRows(), queryMany() (+3 more)

### Community 13 - "Community 13"
Cohesion: 0.14
Nodes (8): useLeaveTo(), openGoogleOAuthPopup(), businessReturnPath(), indianMobileDigits(), BusinessSignInPage(), POINTS, BusinessSignUpPage(), OAUTH_ERRORS

### Community 15 - "Community 15"
Cohesion: 0.16
Nodes (3): Loading(), getLayoutSections(), getWebSurface()

### Community 16 - "Community 16"
Cohesion: 0.18
Nodes (5): BusinessAccountNavBar(), QuoteCardsSkeleton(), QuoteDetailSkeleton(), QuotesListSkeleton(), STATUS_STEPS

### Community 17 - "Community 17"
Cohesion: 0.14
Nodes (6): DashboardData, KNOWN_STATUSES, PH, statusColor, storedPhone(), toE164()

### Community 18 - "Community 18"
Cohesion: 0.15
Nodes (7): documentLink(), documentLink(), RFQ, RFQ_STATUSES, STATUS_STYLES, DocumentApp, documentHostForHost()

### Community 20 - "Community 20"
Cohesion: 0.22
Nodes (7): AUTH_PAGES, AUTH_PAGES_SUBDOMAIN, BusinessLayout(), AccountPage(), useAuth(), CartProvider(), isBusinessHost()

### Community 21 - "Community 21"
Cohesion: 0.22
Nodes (10): CartPage(), CheckoutPage(), MobileTotalBar(), MobileTotalBar(), useToast(), roundStoreCents(), upiFlag(), UseState (+2 more)

### Community 23 - "Community 23"
Cohesion: 0.29
Nodes (5): useStoreConfig(), useStoreIsIndia(), Sk(), Loading(), BusinessPendingPage()

### Community 24 - "Community 24"
Cohesion: 0.22
Nodes (3): pingDb, redis, GET()

### Community 25 - "Community 25"
Cohesion: 0.36
Nodes (4): useStoreCurrency(), emptyItem(), NewRFQPage(), RFQItem

### Community 26 - "Community 26"
Cohesion: 0.25
Nodes (7): compilerOptions, paths, exclude, extends, include, @/*, @business/*

### Community 27 - "Community 27"
Cohesion: 0.32
Nodes (3): ME, expectPageVisible(), watchPageErrors()

### Community 28 - "Community 28"
Cohesion: 0.25
Nodes (4): INDIA_REGION, box, IO, store

### Community 30 - "Community 30"
Cohesion: 0.29
Nodes (3): auth, router, store

### Community 31 - "Community 31"
Cohesion: 0.29
Nodes (4): readerLocale(), auth, router, store

### Community 32 - "Community 32"
Cohesion: 0.29
Nodes (3): change, fetchMock, m

### Community 33 - "Community 33"
Cohesion: 0.33
Nodes (6): OrdersPage(), BusinessOrderDetailPage(), getPaymentStatusColor(), getStatusColor(), useUnitWord(), documentUrlForLocation()

### Community 35 - "Community 35"
Cohesion: 0.40
Nodes (6): Loading(), useOlderHistory(), tc, useStoreFormatters(), BusinessRFQDetail(), BusinessQuotesClient()

### Community 38 - "Community 38"
Cohesion: 0.33
Nodes (4): address, nails, store, user

### Community 40 - "Community 40"
Cohesion: 0.33
Nodes (3): auth, push, router

### Community 41 - "Community 41"
Cohesion: 0.40
Nodes (4): How they run, Migrations, Removing one, Writing one

### Community 43 - "Community 43"
Cohesion: 0.40
Nodes (4): defaultsForCountry(), auth, rfq, store

### Community 49 - "Community 49"
Cohesion: 0.50
Nodes (3): exclude, extends, include

## Knowledge Gaps
- **95 isolated node(s):** `CATEGORY_COLORS`, `viewport`, `AUTH_PAGES`, `AUTH_PAGES_SUBDOMAIN`, `metadata` (+90 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **17 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `bp()` connect `Community 4` to `Community 0`, `Community 1`, `Community 2`, `Community 3`, `Community 5`, `Community 6`, `Community 7`, `Community 8`, `Community 9`, `Community 10`, `Community 11`, `Community 12`, `Community 13`, `Community 17`, `Community 18`, `Community 20`, `Community 21`, `Community 23`, `Community 25`, `Community 33`, `Community 35`?**
  _High betweenness centrality (0.219) - this node is a cross-community bridge._
- **Why does `INDIA_REGION` connect `Community 28` to `Community 32`, `Community 37`, `Community 38`, `Community 39`, `Community 43`, `Community 30`, `Community 31`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._
- **Why does `defaultsForCountry()` connect `Community 43` to `Community 37`, `Community 39`, `Community 30`, `Community 31`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
- **Are the 21 inferred relationships involving `bp()` (e.g. with `BusinessAboutPage()` and `AccountPage()`) actually correct?**
  _`bp()` has 21 INFERRED edges - model-reasoned connections that need verification._
- **Are the 7 inferred relationships involving `useAuth()` (e.g. with `BusinessLayout()` and `AccountPage()`) actually correct?**
  _`useAuth()` has 7 INFERRED edges - model-reasoned connections that need verification._
- **Are the 6 inferred relationships involving `useStoreFormatters()` (e.g. with `AccountPage()` and `OrdersPage()`) actually correct?**
  _`useStoreFormatters()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **Are the 10 inferred relationships involving `BusinessOrderDetailPage()` (e.g. with `useAuth()` and `useCart()`) actually correct?**
  _`BusinessOrderDetailPage()` has 10 INFERRED edges - model-reasoned connections that need verification._