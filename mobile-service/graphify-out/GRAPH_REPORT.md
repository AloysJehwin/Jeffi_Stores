# Graph Report - mobile-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 2535 nodes · 8123 edges · 113 communities (104 shown, 9 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 294 edges (avg confidence: 0.8)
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
- [[_COMMUNITY_Community 86|Community 86]]
- [[_COMMUNITY_Community 87|Community 87]]
- [[_COMMUNITY_Community 88|Community 88]]
- [[_COMMUNITY_Community 89|Community 89]]
- [[_COMMUNITY_Community 90|Community 90]]
- [[_COMMUNITY_Community 91|Community 91]]
- [[_COMMUNITY_Community 92|Community 92]]
- [[_COMMUNITY_Community 93|Community 93]]
- [[_COMMUNITY_Community 94|Community 94]]
- [[_COMMUNITY_Community 95|Community 95]]
- [[_COMMUNITY_Community 96|Community 96]]
- [[_COMMUNITY_Community 97|Community 97]]
- [[_COMMUNITY_Community 98|Community 98]]
- [[_COMMUNITY_Community 99|Community 99]]
- [[_COMMUNITY_Community 100|Community 100]]
- [[_COMMUNITY_Community 101|Community 101]]
- [[_COMMUNITY_Community 102|Community 102]]
- [[_COMMUNITY_Community 103|Community 103]]
- [[_COMMUNITY_Community 104|Community 104]]
- [[_COMMUNITY_Community 112|Community 112]]

## God Nodes (most connected - your core abstractions)
1. `useTokens()` - 175 edges
2. `Text` - 157 edges
3. `api()` - 126 edges
4. `UseState` - 122 edges
5. `money()` - 95 edges
6. `Button()` - 86 edges
7. `cn()` - 81 edges
8. `getTranslations()` - 78 edges
9. `useAuthStore` - 75 edges
10. `useStoreConfig()` - 70 edges

## Surprising Connections (you probably didn't know these)
- `OrderAddressChange()` --calls--> `UseState`  [INFERRED]
  mobile-service/client/src/components/account/OrderAddressChange.tsx → controller-service/src/lib/platform-coupons/admin.ts
- `CheckboxSection()` --calls--> `UseState`  [INFERRED]
  mobile-service/client/src/components/catalog/FilterSheet.tsx → controller-service/src/lib/platform-coupons/admin.ts
- `CategoryCard()` --calls--> `UseState`  [INFERRED]
  mobile-service/client/src/components/info/CategoryOffer.tsx → controller-service/src/lib/platform-coupons/admin.ts
- `YourCoupons()` --calls--> `useQuery()`  [INFERRED]
  mobile-service/client/src/components/cart/YourCoupons.tsx → infra/shared/store-core/src/components/admin/kit/data-toolbar.tsx
- `CustomersAlsoViewed()` --calls--> `useQuery()`  [INFERRED]
  mobile-service/client/src/components/pdp/CustomersAlsoViewed.tsx → infra/shared/store-core/src/components/admin/kit/data-toolbar.tsx

## Import Cycles
- None detected.

## Communities (113 total, 9 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.06
Nodes (58): CHANNELS, NotificationSettingsScreen(), PermissionNotice(), CategoryPreference, getNotificationPreferences(), InboxItem, InboxPage, markNotificationOpened() (+50 more)

### Community 1 - "Community 1"
Cohesion: 0.05
Nodes (49): getHome(), Brand, Category, CheckboxSection(), EMPTY, FiltersButton(), FilterSheet(), fromParams() (+41 more)

### Community 2 - "Community 2"
Cohesion: 0.07
Nodes (39): DELETED, Gradient(), Action, dayOf(), ENDED, STATUS_TONE, checkAccountDeletion(), deleteAccount() (+31 more)

### Community 3 - "Community 3"
Cohesion: 0.05
Nodes (40): DeleteAccountScreen(), useInfiniteList(), useRequireAuth(), ProfileScreen(), formatDate(), HowItWorks(), ReferralsScreen(), statusChip() (+32 more)

### Community 4 - "Community 4"
Cohesion: 0.07
Nodes (45): loadAuthPortal(), listNotifications(), AccountCacheReset(), AuthRehydrator(), CartRehydrator(), LocaleSync(), parked, queryClient (+37 more)

### Community 5 - "Community 5"
Cohesion: 0.07
Nodes (42): AccountMobileHeader(), AccountNavItem, isNavActive(), NAV, NavEntry, OFF, QUOTES, REFERRALS (+34 more)

### Community 6 - "Community 6"
Cohesion: 0.06
Nodes (39): BrandCard(), Thumb(), COPY, safeHref(), FEATURES, FeedMedia(), FILL, Watched() (+31 more)

### Community 7 - "Community 7"
Cohesion: 0.06
Nodes (40): BuyNowResult, CartLine, getCategoryRows(), getFreeDeliveryThreshold(), getPdpProduct(), getProductReviews(), getVaultOwned(), notifyBackInStock() (+32 more)

### Community 8 - "Community 8"
Cohesion: 0.09
Nodes (37): addPdpToCart(), getAffinity(), ProductHead(), round2(), COLUMN_BOX, ColumnHead(), TableRow(), TableSort (+29 more)

### Community 9 - "Community 9"
Cohesion: 0.08
Nodes (38): getEddForPin(), PdpVariant, Fields, optionDelivery, value(), parsePriorPrice(), priorKey(), purchasableNow() (+30 more)

### Community 10 - "Community 10"
Cohesion: 0.11
Nodes (36): finishSignIn(), getPendingGoogle(), GoogleSignup, setPendingGoogle(), AuthScreen(), GoogleRow(), TermsNote(), CHANNEL (+28 more)

### Community 11 - "Community 11"
Cohesion: 0.04
Nodes (46): dependencies, expo, expo-application, expo-clipboard, expo-constants, expo-dev-client, expo-document-picker, expo-font (+38 more)

### Community 12 - "Community 12"
Cohesion: 0.07
Nodes (34): InfiniteList, COUPON_TONE, CouponRow(), formatDate(), formatMoney(), historyLabel(), HistoryRow(), HowItWorks() (+26 more)

### Community 13 - "Community 13"
Cohesion: 0.08
Nodes (30): BrandDetail, BrandWithCount, getBrand(), listBrands(), listBrandsWithCounts(), CategoryDetail, getCategory(), listCategories() (+22 more)

### Community 14 - "Community 14"
Cohesion: 0.07
Nodes (33): BusinessHomeParams, BusinessHomePart, getBusinessHome(), BusinessOffers(), BusinessReorder(), BusinessHomeContext, businessHomeParams(), businessSettings() (+25 more)

### Community 15 - "Community 15"
Cohesion: 0.10
Nodes (30): IconButton(), KeyboardScroll, Lightbox(), List(), ListExtras, ListProps, SectionedList(), SectionedListProps (+22 more)

### Community 16 - "Community 16"
Cohesion: 0.10
Nodes (33): Mosaic(), FeaturedProducts(), SignedOutSettings(), AiInsight(), Kind, ROUTES, Row, rowsToCards() (+25 more)

### Community 17 - "Community 17"
Cohesion: 0.07
Nodes (32): MosaicRow(), BounceDot(), Card(), FEATHER, FILL, PageReveal(), Parallax(), Radius (+24 more)

### Community 18 - "Community 18"
Cohesion: 0.08
Nodes (34): Gallery(), Countdown(), DealCountdown(), dealEndsAt(), DealHead(), pad(), Carousel(), FILL (+26 more)

### Community 19 - "Community 19"
Cohesion: 0.11
Nodes (30): AccountTabRow(), ShareCard(), TierCard(), AppConfig, appConfigQuery, isOlderVersion(), CompareBar(), SlideCardView() (+22 more)

### Community 20 - "Community 20"
Cohesion: 0.10
Nodes (31): postForm(), authPost(), logout(), sendBankProof(), appFetch(), appHeaders(), authHeaders(), AuthPortal (+23 more)

### Community 21 - "Community 21"
Cohesion: 0.05
Nodes (37): backgroundColor, foregroundImage, adaptiveIcon, googleServicesFile, package, predictiveBackGestureEnabled, projectId, typedRoutes (+29 more)

### Community 22 - "Community 22"
Cohesion: 0.07
Nodes (26): comeBack(), CONFETTI_TINTS, fetchGameState(), gamePath(), Phase, Piece, PlayResult, polar() (+18 more)

### Community 23 - "Community 23"
Cohesion: 0.10
Nodes (33): HANDLING, ageRange(), ALIASED_SPEC_KEYS, AliasedColumn, buildSpecGroups(), canonicalSpecKey(), COLUMN_SPEC_ALIASES, countryName() (+25 more)

### Community 24 - "Community 24"
Cohesion: 0.08
Nodes (26): app, db(), dbReady, fail(), port, parseAcceptLanguage(), mainPool(), probe (+18 more)

### Community 25 - "Community 25"
Cohesion: 0.09
Nodes (27): AddressesScreen(), AddAddressSheet(), addressCountry(), AddressFormData, addressPhoneOk(), AddressSheet(), emptyAddressForm, IntlAddressFields() (+19 more)

### Community 26 - "Community 26"
Cohesion: 0.07
Nodes (33): ItemState, ReviewItem, ReviewModal(), TAGS, abandonSignup(), acceptPolicies(), DashboardData, DetailItem (+25 more)

### Community 27 - "Community 27"
Cohesion: 0.10
Nodes (22): addToWishlist(), getWishlist(), removeFromWishlist(), TaxNote(), configNumber(), RecentlyViewed(), sectionLimit(), PdpRecentlyViewed() (+14 more)

### Community 28 - "Community 28"
Cohesion: 0.10
Nodes (27): useSwitchStore(), CategoryCard(), Callout(), STORES, StoreSwitch(), LanguagePicker(), Thumb(), Photo() (+19 more)

### Community 29 - "Community 29"
Cohesion: 0.09
Nodes (22): getHomeFeed(), getHomeSections(), Draw, HomeLayoutSkeleton(), ROW_BG, SectionSkeleton(), FeedItemView(), HOME_VIEWABILITY (+14 more)

### Community 30 - "Community 30"
Cohesion: 0.10
Nodes (28): getListing(), getProductBySlug(), ListingFacets, ListingFacetValue, ListingModel, ListingPage, listProducts(), ProductQuery (+20 more)

### Community 31 - "Community 31"
Cohesion: 0.21
Nodes (26): CartLine, CartLineItem(), BrandChip(), LineDeliveryNote(), SkuText(), VariantChips(), boughtFactor(), exGstLinePrice() (+18 more)

### Community 32 - "Community 32"
Cohesion: 0.06
Nodes (31): Ads, Advertising ID, App access / Sign-in details, Content rating (IARC questionnaire), COVID-19 contact tracing / status, Data safety, Financial features, Government apps (+23 more)

### Community 33 - "Community 33"
Cohesion: 0.12
Nodes (22): AddressLines(), MATCH_FIELDS, OrderAddressChange(), AddressChangeInfo, AddressLike, requestAddressChange(), withdrawAddressChange(), AnimatedCircle (+14 more)

### Community 34 - "Community 34"
Cohesion: 0.10
Nodes (22): getBankTransfer(), manualChoice(), createOrderDraft(), checkPendingPayment(), createRazorpayOrder(), razorpayDisplayConfig(), RazorpayOrder, verifyPayment() (+14 more)

### Community 35 - "Community 35"
Cohesion: 0.14
Nodes (27): BY_ISO, callingCodeOf(), CODES, dropTrunkPrefix(), fitsCountry(), formPhone(), HINTS, INDIA (+19 more)

### Community 36 - "Community 36"
Cohesion: 0.08
Nodes (22): ButtonProps, FRAME, HEIGHT, ICON, ICON_BOX, ICON_FRAME, ICON_SIZE, IconButtonProps (+14 more)

### Community 37 - "Community 37"
Cohesion: 0.10
Nodes (21): ListingCard, Row, Backdrop(), CAPTION, FILL, Motion, PEEK, pickImage() (+13 more)

### Community 38 - "Community 38"
Cohesion: 0.08
Nodes (26): deviceLabel(), SessionsScreen(), AccountUser, ApprovalStatus, BusinessDetails, BusinessHome, BusinessHomeOrder, BusinessHomeQuote (+18 more)

### Community 39 - "Community 39"
Cohesion: 0.11
Nodes (23): BankTransferInfo, ProofFile, Account(), DOCUMENT_TYPES, ProofForm(), today(), calendarWeek(), DateField() (+15 more)

### Community 40 - "Community 40"
Cohesion: 0.15
Nodes (22): cancelUpiPayment(), checkUpiPayment(), confirmUpiUtr(), getUpiStatus(), intentPath(), startUpiPayment(), CheckoutUpiScreen(), clock() (+14 more)

### Community 41 - "Community 41"
Cohesion: 0.12
Nodes (18): CLASSIC_TYPES, getManualPay(), manualMethodIdOf(), ManualMethodType, ManualPayInfo, NEWER_FIELDS, normalizeReference(), PayeeField (+10 more)

### Community 42 - "Community 42"
Cohesion: 0.10
Nodes (18): cancelOrderWith(), confirmOrderChange(), getOrderDetails(), getOrderReviews(), getReturnInfo(), rejectAdjustment(), rejectVariantChange(), submitReturnRequest() (+10 more)

### Community 43 - "Community 43"
Cohesion: 0.11
Nodes (20): RfqMessage, rfqStatusLabel(), rfqTone(), Bubble(), counterOf(), EDITABLE, EditLine, Item (+12 more)

### Community 44 - "Community 44"
Cohesion: 0.12
Nodes (20): AddedToCart, BuyNowIntent, CartItemUnit, CartLineImage, CartResponse, CheckoutIntent, CouponNudge, createBuyNowIntent() (+12 more)

### Community 45 - "Community 45"
Cohesion: 0.12
Nodes (21): getAppConfig(), sendOtp(), businessDiscountPreview(), addToCart(), applyCoupon(), CouponResult, getCheckoutIntent(), getPrimaryImage() (+13 more)

### Community 46 - "Community 46"
Cohesion: 0.16
Nodes (20): plainAmount(), AMOUNTS, dated(), dates, formatter(), inr(), numberTag(), plain() (+12 more)

### Community 47 - "Community 47"
Cohesion: 0.14
Nodes (15): PdpImage, ShowcaseCard(), ShowcaseCategory, useColumnWidth(), useImageSource(), Ribbon, RibbonTone, TONES (+7 more)

### Community 48 - "Community 48"
Cohesion: 0.13
Nodes (18): OrderDetails, ReturnInfo, Item(), Line(), OrderItemRow(), OrderItemsTop(), OrderTotals(), CANCELLABLE_STATUSES (+10 more)

### Community 49 - "Community 49"
Cohesion: 0.14
Nodes (17): errorText(), getTranslations(), currentLocale(), openPolicyPdf(), POLICY_ICONS, priceBand(), CompareItem, CurrentTick() (+9 more)

### Community 50 - "Community 50"
Cohesion: 0.28
Nodes (17): PhoneVerifyModal(), dobAccepted(), DobInput(), dobRange(), isValidDob(), PolicyConsent(), useDobOptional(), BusinessSignupScreen() (+9 more)

### Community 51 - "Community 51"
Cohesion: 0.12
Nodes (16): badge(), DATE, DATE_TIME, DB_TYPE, EXCEPTION_TYPES, FORWARD_STEP, LABEL, OrderTracking() (+8 more)

### Community 52 - "Community 52"
Cohesion: 0.13
Nodes (15): Decide, OrderCards(), ConfirmCard(), PayloadView(), Props, ChipsPayload, ConfirmPayload, LinkPayload (+7 more)

### Community 53 - "Community 53"
Cohesion: 0.13
Nodes (14): getRazorpayOffers(), GRADIENTS, RazorpayOffers(), DIRECTION, Gradient(), GradientDir, GradientStop, linearGradient() (+6 more)

### Community 54 - "Community 54"
Cohesion: 0.18
Nodes (16): ScreenTracker(), AnalyticsItem, FirebaseAnalytics, Instance, itemsValue(), params(), purchased, PurchaseOrder (+8 more)

### Community 55 - "Community 55"
Cohesion: 0.18
Nodes (13): safeHref(), Strip(), isolateLtr(), JOINED, joinsLetters(), LTR_KEYBOARDS, mirrorGradient(), mirrorOffset() (+5 more)

### Community 56 - "Community 56"
Cohesion: 0.12
Nodes (17): Brand, Category, Order, Product, ProductImage, ProductVariant, User, BrandProfile (+9 more)

### Community 57 - "Community 57"
Cohesion: 0.20
Nodes (16): decideSupportAction(), getAboutCategories(), getPolicy(), inAppLanguage(), listPolicies(), Policy, PolicySummary, post() (+8 more)

### Community 58 - "Community 58"
Cohesion: 0.18
Nodes (14): checkDelivery(), birthDateOptional(), crossesCustoms(), isEuropeanStore(), minReturnDays(), OUTSIDE_EU, PerkTile, perkTiles() (+6 more)

### Community 59 - "Community 59"
Cohesion: 0.13
Nodes (11): CategoryIcon(), ICONS, NAME_MAP, resolveByName(), SectionHeading(), friendlyCount(), Stars(), ValueStats() (+3 more)

### Community 60 - "Community 60"
Cohesion: 0.17
Nodes (14): applyDiscount(), errMsg(), createRfq(), getReviewCoupon(), Cell(), PriceBreakdown(), RequestQuoteProduct, RequestQuoteSheet() (+6 more)

### Community 61 - "Community 61"
Cohesion: 0.16
Nodes (8): IconByName(), ICONS, ICONS, ICON_BG, indianPromise(), reviewPromises(), BenefitItem, WhyUsItem

### Community 62 - "Community 62"
Cohesion: 0.14
Nodes (13): BG, Composed(), Data, GAP, H, ICON, ITEMS, Node (+5 more)

### Community 63 - "Community 63"
Cohesion: 0.21
Nodes (11): Ring(), Row(), StoryViewerHost(), Viewer(), Stories(), isGroupSeen(), openStories(), StoryState (+3 more)

### Community 64 - "Community 64"
Cohesion: 0.15
Nodes (6): GALLERY, undiciMock, up(), auth, captured, dbQuery

### Community 65 - "Community 65"
Cohesion: 0.21
Nodes (11): NewRfqItem, setQuotePrefill(), takeQuotePrefill(), unitOptions(), useRequireBusiness(), fmtQty(), fromPrefill(), Line (+3 more)

### Community 66 - "Community 66"
Cohesion: 0.18
Nodes (12): closeSupportSession(), getOpenSupportSession(), deviceLang(), STARTERS, SupportChat(), LOCALES, firstSupportLanguage(), isActive() (+4 more)

### Community 67 - "Community 67"
Cohesion: 0.16
Nodes (9): getSupportSession(), listSupportMessages(), supportStream(), useAppState(), Item, RANK, Typing, useSupportChat (+1 more)

### Community 68 - "Community 68"
Cohesion: 0.21
Nodes (13): extOf(), fromAsset(), Picked, Source, kindOf(), PickedFile, ReadyAttachment, Composer() (+5 more)

### Community 69 - "Community 69"
Cohesion: 0.15
Nodes (12): reactNativeDirectoryCheck, expo, doctor, license, main, name, private, exclude (+4 more)

### Community 70 - "Community 70"
Cohesion: 0.15
Nodes (13): minimatch, overrides, cross-spawn@^7.0.0, css-what, @expo/fingerprint, @grpc/grpc-js, minimatch@^11.0.0, node-forge (+5 more)

### Community 71 - "Community 71"
Cohesion: 0.23
Nodes (10): BottomSheet(), FooterSlot, SheetFooter(), SPRING, ConfirmHost(), ConfirmRequest, ConfirmState, useConfirm (+2 more)

### Community 72 - "Community 72"
Cohesion: 0.26
Nodes (9): cache, files, messagesFor(), overlay(), I18nProvider(), mergeCatalog(), mergeTrees(), Messages (+1 more)

### Community 73 - "Community 73"
Cohesion: 0.21
Nodes (8): initials(), StoreLogo(), SearchBrand, SearchCategory, SearchProduct, SearchResult, TopNav(), TopNavProps

### Community 74 - "Community 74"
Cohesion: 0.20
Nodes (11): imageSource(), imageUri(), PRODUCT_PARAMS, RemoteImage, RESIZE_HOSTS, RESIZE_WIDTHS, SITE_URL, sitePageUrl() (+3 more)

### Community 75 - "Community 75"
Cohesion: 0.17
Nodes (11): license, name, private, scripts, dev, predev, start, test (+3 more)

### Community 76 - "Community 76"
Cohesion: 0.40
Nodes (9): ist(), shortDate(), wall(), calendarDate(), dayKey(), dayLabel(), sameDay(), timeLabel() (+1 more)

### Community 77 - "Community 77"
Cohesion: 0.22
Nodes (7): MessageBubble(), Props, rich(), MessageList(), Props, languageLabel(), SupportMessage

### Community 78 - "Community 78"
Cohesion: 0.18
Nodes (11): devDependencies, babel-preset-expo, @types/react, typescript, devDependencies, @types/node, @types/pg, typescript (+3 more)

### Community 79 - "Community 79"
Cohesion: 0.18
Nodes (6): plugin, scaleDefaults, SCALES, tokens, fonts, Scheme

### Community 80 - "Community 80"
Cohesion: 0.29
Nodes (10): deviceLocale(), effectiveLocale(), LocaleState, OfferedLocales, parseOffered(), usable(), isLocale(), isOffered() (+2 more)

### Community 81 - "Community 81"
Cohesion: 0.18
Nodes (11): dependencies, @aws-sdk/client-secrets-manager, fastify, @fastify/rate-limit, ioredis, @jeffi/i18n, @jeffi/telemetry, @jeffi/tenancy (+3 more)

### Community 82 - "Community 82"
Cohesion: 0.20
Nodes (9): compilerOptions, paths, strict, types, extends, include, @/*, @jeffi/i18n (+1 more)

### Community 83 - "Community 83"
Cohesion: 0.40
Nodes (7): applyDirection(), layoutDir(), Dir, flagsFor(), Turn, turnFor(), localeDir()

### Community 84 - "Community 84"
Cohesion: 0.27
Nodes (9): DefaultAddress, eddCache, eddKey(), eddValues, fetchEdd(), invalidateEddCache(), peekEdd(), resolveEdd() (+1 more)

### Community 85 - "Community 85"
Cohesion: 0.27
Nodes (9): Display, hasColour(), hasFamily(), JoinedScript, Nested, PLAIN, preset(), TextProps (+1 more)

### Community 86 - "Community 86"
Cohesion: 0.25
Nodes (8): RfqStatus, paymentLabel(), paymentTone(), quotationUrl(), RFQ_STATUS_TONE, RFQ_STATUSES, RFQ_UNITS, invoiceUrl()

### Community 87 - "Community 87"
Cohesion: 0.31
Nodes (6): ManualMethod, getStoreConfig(), StoreConfig, api, StoreRegion, RegionState

### Community 88 - "Community 88"
Cohesion: 0.22
Nodes (9): scripts, android, build:dev:android, build:preview:android, build:prod:android, ios, start, typecheck (+1 more)

### Community 89 - "Community 89"
Cohesion: 0.28
Nodes (7): CTA, Eyebrow(), SHADOW_ROOM, SlideBadge(), SlideCta(), BADGE_BG, badgeBg()

### Community 90 - "Community 90"
Cohesion: 0.50
Nodes (6): getAccountLocale(), putAccountLocale(), pickLanguage(), save(), settle(), syncAccountLocale()

### Community 91 - "Community 91"
Cohesion: 0.48
Nodes (6): AppLanguage(), nameOf(), useLocaleStore, ownDirection(), localeStatus, offeredLocales()

### Community 92 - "Community 92"
Cohesion: 0.33
Nodes (6): local(), Picture(), AttachmentView(), FileTile(), SupportAttachment, toast

### Community 94 - "Community 94"
Cohesion: 0.38
Nodes (6): DeliveryEstimate(), IconTile(), TrackingCard(), getEddDisplay(), resolveOrderEdd(), Undo2

### Community 95 - "Community 95"
Cohesion: 0.33
Nodes (3): OfferCategory, CategoryCard(), ICONS

### Community 96 - "Community 96"
Cohesion: 0.33
Nodes (5): config, { getDefaultConfig }, i18nEntry, path, { withNativeWind }

### Community 100 - "Community 100"
Cohesion: 0.50
Nodes (3): exclude, extends, include

## Knowledge Gaps
- **576 isolated node(s):** `IntlAddressValue`, `PinState`, `TYPES`, `GoogleSignup`, `CHANNEL` (+571 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Text` connect `Community 2` to `Community 0`, `Community 1`, `Community 3`, `Community 4`, `Community 5`, `Community 6`, `Community 7`, `Community 8`, `Community 9`, `Community 10`, `Community 12`, `Community 13`, `Community 14`, `Community 15`, `Community 16`, `Community 17`, `Community 18`, `Community 19`, `Community 22`, `Community 23`, `Community 26`, `Community 27`, `Community 28`, `Community 30`, `Community 31`, `Community 33`, `Community 34`, `Community 36`, `Community 37`, `Community 39`, `Community 40`, `Community 41`, `Community 42`, `Community 43`, `Community 44`, `Community 45`, `Community 47`, `Community 48`, `Community 49`, `Community 50`, `Community 51`, `Community 52`, `Community 53`, `Community 58`, `Community 59`, `Community 60`, `Community 61`, `Community 62`, `Community 63`, `Community 65`, `Community 66`, `Community 68`, `Community 71`, `Community 73`, `Community 77`, `Community 85`, `Community 89`, `Community 92`, `Community 94`, `Community 95`, `Community 97`?**
  _High betweenness centrality (0.103) - this node is a cross-community bridge._
- **Why does `useTokens()` connect `Community 28` to `Community 0`, `Community 1`, `Community 2`, `Community 3`, `Community 4`, `Community 5`, `Community 6`, `Community 7`, `Community 8`, `Community 9`, `Community 12`, `Community 13`, `Community 14`, `Community 15`, `Community 16`, `Community 17`, `Community 19`, `Community 22`, `Community 27`, `Community 29`, `Community 30`, `Community 31`, `Community 36`, `Community 37`, `Community 39`, `Community 40`, `Community 41`, `Community 43`, `Community 45`, `Community 47`, `Community 48`, `Community 49`, `Community 50`, `Community 52`, `Community 53`, `Community 58`, `Community 59`, `Community 62`, `Community 63`, `Community 66`, `Community 68`, `Community 73`, `Community 79`, `Community 92`, `Community 94`?**
  _High betweenness centrality (0.096) - this node is a cross-community bridge._
- **Why does `api()` connect `Community 45` to `Community 0`, `Community 2`, `Community 3`, `Community 4`, `Community 5`, `Community 7`, `Community 8`, `Community 10`, `Community 12`, `Community 13`, `Community 14`, `Community 16`, `Community 19`, `Community 20`, `Community 25`, `Community 26`, `Community 27`, `Community 29`, `Community 30`, `Community 33`, `Community 34`, `Community 38`, `Community 40`, `Community 41`, `Community 42`, `Community 44`, `Community 51`, `Community 57`, `Community 58`, `Community 60`, `Community 66`, `Community 67`, `Community 73`, `Community 84`, `Community 87`, `Community 90`?**
  _High betweenness centrality (0.041) - this node is a cross-community bridge._
- **Are the 18 inferred relationships involving `useTokens()` (e.g. with `OrderCards()` and `Callout()`) actually correct?**
  _`useTokens()` has 18 INFERRED edges - model-reasoned connections that need verification._
- **Are the 122 inferred relationships involving `UseState` (e.g. with `AddressesScreen()` and `AddAddressSheet()`) actually correct?**
  _`UseState` has 122 INFERRED edges - model-reasoned connections that need verification._
- **Are the 3 inferred relationships involving `money()` (e.g. with `currentLocale()` and `formatAmount()`) actually correct?**
  _`money()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `IntlAddressValue`, `PinState`, `TYPES` to the rest of the system?**
  _576 weakly-connected nodes found - possible documentation gaps or missing edges._