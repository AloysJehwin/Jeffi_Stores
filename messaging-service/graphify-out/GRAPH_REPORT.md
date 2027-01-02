# Graph Report - messaging-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 897 nodes · 1911 edges · 47 communities (41 shown, 6 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 20 edges (avg confidence: 0.8)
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

## God Nodes (most connected - your core abstractions)
1. `poolsForTenant()` - 40 edges
2. `db` - 35 edges
3. `compose()` - 26 edges
4. `chargeAndSend()` - 22 edges
5. `submitStoreTemplates()` - 21 edges
6. `tenantSender` - 17 edges
7. `messagingProvider` - 16 edges
8. `sendMessage()` - 14 edges
9. `scripts` - 13 edges
10. `env()` - 12 edges

## Surprising Connections (you probably didn't know these)
- `shellIn()` --calls--> `getTranslator()`  [INFERRED]
  messaging-service/src/mail-shell.ts → infra/shared/i18n/src/load.ts
- `sendMedia()` --calls--> `cloudMedia()`  [INFERRED]
  messaging-service/src/providers/meta.ts → infra/shared/api-contracts/src/wa-cloud.ts
- `sendWhatsApp()` --calls--> `cloudTemplate()`  [INFERRED]
  messaging-service/src/providers/meta.ts → infra/shared/api-contracts/src/wa-cloud.ts
- `sendWhatsApp()` --calls--> `cloudText()`  [INFERRED]
  messaging-service/src/providers/meta.ts → infra/shared/api-contracts/src/wa-cloud.ts
- `abroadCharge` --calls--> `countryOfNumber()`  [INFERRED]
  messaging-service/src/abroad.ts → infra/shared/pricing/src/abroad.ts

## Import Cycles
- None detected.

## Communities (47 total, 6 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.05
Nodes (52): arg(), audiences, by, domains, entries, fresh, limit, list() (+44 more)

### Community 1 - "Community 1"
Cohesion: 0.06
Nodes (57): args, bodies, catalogSlugs, checkEntry(), checkWords(), domains, english, errors (+49 more)

### Community 2 - "Community 2"
Cohesion: 0.06
Nodes (48): vars(), APPLY, Row, APPLY, main(), maxPlaceholder(), Row, shiftBlocks() (+40 more)

### Community 3 - "Community 3"
Cohesion: 0.07
Nodes (45): cache, ctor, awsDown(), awsSmsConfigured(), awsTemplatesConfigured(), awsWhatsAppConfigured(), createTemplate(), credentials() (+37 more)

### Community 4 - "Community 4"
Cohesion: 0.08
Nodes (41): emailConfigured(), sendEmail(), t(), Transport, SenderAudience, callbacksEnabled(), client(), dropTrunkPrefix() (+33 more)

### Community 5 - "Community 5"
Cohesion: 0.07
Nodes (38): approvedOn(), archiveTemplate(), defaultBlocksFormat(), DltRow, Executor, FamilyRow, findById(), findBySlug() (+30 more)

### Community 6 - "Community 6"
Cohesion: 0.08
Nodes (36): eventPriceUsd(), db, one(), q(), applySmsEvent(), applyStatus(), deliveryReason(), REASONS (+28 more)

### Community 7 - "Community 7"
Cohesion: 0.07
Nodes (33): ACCOUNT_KEYS, cache, invalidateTenantSenders(), OWN_ONLY, SenderChannel, SenderError, SenderOverride, SenderProvider (+25 more)

### Community 8 - "Community 8"
Cohesion: 0.10
Nodes (38): graph(), num(), AUDIO, businessVerification(), CAPTIONED, createTemplate(), Creds, env() (+30 more)

### Community 9 - "Community 9"
Cohesion: 0.05
Nodes (18): app, dbReady, FastifyRequest, BatchMessageRequest, BulkItemError, BulkMessagesRequest, SendPushRequest, ServiceClaims (+10 more)

### Community 10 - "Community 10"
Cohesion: 0.12
Nodes (35): isTransient(), markFailed(), markSent(), Claim, claimDispatch(), ClaimResult, dedupeKeyOf(), errorText() (+27 more)

### Community 11 - "Community 11"
Cohesion: 0.10
Nodes (30): Locale, pickTemplateVariant(), actionVars(), approvedMetaRef(), Candidate, categoryOf(), ChannelLock, compose() (+22 more)

### Community 12 - "Community 12"
Cohesion: 0.08
Nodes (24): dependencies, @aws-sdk/client-pinpoint-sms-voice-v2, @aws-sdk/client-secrets-manager, @aws-sdk/client-socialmessaging, fastify, @fastify/formbody, @fastify/rate-limit, @jeffi/api-contracts (+16 more)

### Community 14 - "Community 14"
Cohesion: 0.17
Nodes (11): assertPublic(), fetchMedia(), hosted, hostMedia(), hostUrl(), MediaError, normalizeMedia(), PASS_THROUGH (+3 more)

### Community 15 - "Community 15"
Cohesion: 0.18
Nodes (12): numberTagFor(), currencyPrefix(), DEFAULT_SIGN, missingKeys(), render(), RS_BEFORE_TOKEN, SAID_ABROAD, SIGN_BEFORE_TOKEN (+4 more)

### Community 16 - "Community 16"
Cohesion: 0.25
Nodes (12): ApprovalCreateInput, ApprovalResource, auth(), call(), ContentCreateInput, ContentResource, createContent(), deleteContent() (+4 more)

### Community 17 - "Community 17"
Cohesion: 0.15
Nodes (13): scripts, dev, predev, seed:catalog, start, test, typecheck, wa:brand-token (+5 more)

### Community 18 - "Community 18"
Cohesion: 0.21
Nodes (11): APPLY, current(), norm(), old, Row, sameContent(), seeds, TENANT_DBS (+3 more)

### Community 19 - "Community 19"
Cohesion: 0.18
Nodes (10): dryRun, force, missing, seeds, WA_APPROVED_SIDS, blocksIn(), copyOf(), english (+2 more)

### Community 20 - "Community 20"
Cohesion: 0.28
Nodes (11): assertCanEdit(), DEFAULTS, forbidden(), getSettings(), markReview(), MessagingSettings, putSettings(), reviewDecision() (+3 more)

### Community 21 - "Community 21"
Cohesion: 0.21
Nodes (6): auth(), auth(), picks, auth(), routes, signServiceToken()

### Community 22 - "Community 22"
Cohesion: 0.17
Nodes (8): createFormatters(), getTranslator(), languageVars(), SendError, systemVars(), currencyOf(), storeRegion(), dbState

### Community 23 - "Community 23"
Cohesion: 0.21
Nodes (9): parseStoreRegion(), REGION_KEYS, StoreRegion, cache, KEYS, storeSettings, SWITCHES, future (+1 more)

### Community 25 - "Community 25"
Cohesion: 0.44
Nodes (9): createFlag(), httpErr(), isFlagship(), isMaster(), poolFor(), standardErr(), submitHandler(), syncHandler() (+1 more)

### Community 26 - "Community 26"
Cohesion: 0.25
Nodes (8): devDependencies, @types/node, @types/nodemailer, @types/pg, typescript, vitest, @vitest/coverage-v8, TypeScript

### Community 27 - "Community 27"
Cohesion: 0.25
Nodes (4): sendPush(), lifecycle, auth(), rows

### Community 28 - "Community 28"
Cohesion: 0.36
Nodes (8): afterSave(), by(), governed(), guardEdit(), isAdmin(), libraryCaller(), settingsFor(), spaceOf()

### Community 29 - "Community 29"
Cohesion: 0.25
Nodes (5): INDIA_REGION, auth(), GERMANY, region, standard

### Community 30 - "Community 30"
Cohesion: 0.29
Nodes (6): CATALOG, ORDER_PAGE_VARS, NON_UTILITY_WA_SLUGS, emails, old, SYSTEM

### Community 31 - "Community 31"
Cohesion: 0.33
Nodes (5): assertChannelOn(), channelLocks(), labelOf(), noMarketingAbroad(), future

### Community 32 - "Community 32"
Cohesion: 0.33
Nodes (5): license, name, private, type, version

### Community 33 - "Community 33"
Cohesion: 0.40
Nodes (4): How they run, Migrations, Removing one, Writing one

### Community 35 - "Community 35"
Cohesion: 0.40
Nodes (4): AWS_BUSY, META_RATE, NOT_REACHED, SMTP_LATER

### Community 36 - "Community 36"
Cohesion: 0.40
Nodes (4): LEGACY_SLUGS, LEGACY_TO_V2, main(), TemplateSeed

### Community 37 - "Community 37"
Cohesion: 0.50
Nodes (3): api(), auth(), dbRows

### Community 38 - "Community 38"
Cohesion: 0.50
Nodes (3): Files, Rules (`npm run wa:library:check` enforces them), WhatsApp template library

### Community 39 - "Community 39"
Cohesion: 0.50
Nodes (3): exclude, extends, include

### Community 40 - "Community 40"
Cohesion: 0.50
Nodes (4): startWorker(), onStop(), onStopAndWait(), startBackground()

### Community 43 - "Community 43"
Cohesion: 0.67
Nodes (3): currencyDigits(), sampleAmount(), sampleFor()

## Knowledge Gaps
- **269 isolated node(s):** `picks`, `routes`, `Config`, `Files`, `Rules (`npm run wa:library:check` enforces them)` (+264 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `db` connect `Community 6` to `Community 0`, `Community 2`, `Community 3`, `Community 4`, `Community 5`, `Community 36`, `Community 7`, `Community 9`, `Community 10`, `Community 11`, `Community 18`, `Community 19`, `Community 20`, `Community 22`, `Community 23`, `Community 27`, `Community 31`?**
  _High betweenness centrality (0.076) - this node is a cross-community bridge._
- **Why does `poolsForTenant()` connect `Community 0` to `Community 1`, `Community 2`, `Community 3`, `Community 36`, `Community 5`, `Community 6`, `Community 9`, `Community 11`, `Community 18`, `Community 22`, `Community 23`, `Community 25`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._
- **Why does `CATALOG` connect `Community 30` to `Community 0`, `Community 1`, `Community 36`, `Community 9`, `Community 11`, `Community 13`, `Community 15`, `Community 18`, `Community 19`, `Community 24`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **What connects `picks`, `routes`, `Config` to the rest of the system?**
  _269 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.05217391304347826 - nodes in this community are weakly interconnected._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.057859703020993344 - nodes in this community are weakly interconnected._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.06203007518796992 - nodes in this community are weakly interconnected._