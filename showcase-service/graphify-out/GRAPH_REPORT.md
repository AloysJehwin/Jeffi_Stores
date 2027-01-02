# Graph Report - showcase-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 406 nodes · 713 edges · 33 communities (24 shown, 9 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 35 edges (avg confidence: 0.8)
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
- [[_COMMUNITY_Community 18|Community 18]]
- [[_COMMUNITY_Community 19|Community 19]]
- [[_COMMUNITY_Community 20|Community 20]]
- [[_COMMUNITY_Community 21|Community 21]]
- [[_COMMUNITY_Community 22|Community 22]]
- [[_COMMUNITY_Community 24|Community 24]]
- [[_COMMUNITY_Community 25|Community 25]]
- [[_COMMUNITY_Community 26|Community 26]]
- [[_COMMUNITY_Community 29|Community 29]]

## God Nodes (most connected - your core abstractions)
1. `ShowcasePage()` - 19 edges
2. `currentSite` - 18 edges
3. `PreviewPage()` - 17 edges
4. `shareImage()` - 14 edges
5. `siteOrigin()` - 12 edges
6. `emailLeadToOwner()` - 10 edges
7. `loadPreview()` - 10 edges
8. `ShowcaseSiteRow` - 10 edges
9. `ShowcaseAccessibilityPage()` - 9 edges
10. `PreviewState` - 9 edges

## Surprising Connections (you probably didn't know these)
- `ShowcaseAccessibilityPage()` --calls--> `tc`  [INFERRED]
  showcase-service/src/app/accessibility/page.tsx → infra/shared/store-core/tests/lib/filters/wallet-entity.test.ts
- `RootLayout()` --calls--> `scriptFontCss()`  [INFERRED]
  showcase-service/src/app/layout.tsx → infra/shared/store-core/src/app-shell/script-fonts.ts
- `POST()` --calls--> `getTranslations()`  [INFERRED]
  showcase-service/src/app/api/leads/route.ts → mobile-service/client/src/i18n/index.tsx
- `POST()` --calls--> `insertShowcaseLead()`  [INFERRED]
  showcase-service/src/app/api/leads/route.ts → infra/shared/store-core/src/lib/showcase/store.ts
- `RootLayout()` --calls--> `localeDir()`  [INFERRED]
  showcase-service/src/app/layout.tsx → infra/shared/i18n/src/config.ts

## Import Cycles
- 1-file cycle: `showcase-service/src/instrumentation.ts -> showcase-service/src/instrumentation.ts`

## Communities (33 total, 9 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.07
Nodes (45): brandContrastCss(), ShowcaseAccessibilityPage(), pageCredits(), generateMetadata(), ShowcasePage(), WHY, robots(), sitemap() (+37 more)

### Community 1 - "Community 1"
Cohesion: 0.08
Nodes (33): CITY_HEADERS, COUNTRY_HEADERS, decoded(), first(), Geo, Headers, REGION_HEADERS, visitorGeo() (+25 more)

### Community 2 - "Community 2"
Cohesion: 0.11
Nodes (27): absolute(), clip(), localBusinessJsonLd(), previewMetadata(), siteMetadata(), tabIcon(), Words, cardPicture() (+19 more)

### Community 3 - "Community 3"
Cohesion: 0.07
Nodes (13): viewport, scriptFontCss(), multilingualFor, pageLocale, sourceLocale(), m, site, TranslatableSite (+5 more)

### Community 4 - "Community 4"
Cohesion: 0.09
Nodes (24): bare(), loadPreview(), PreviewLoad, PreviewState, sectionHashes(), siteServesHost(), { checkShowcasePreviewToken, getShowcaseById }, SITE (+16 more)

### Community 5 - "Community 5"
Cohesion: 0.13
Nodes (17): getPreferredLocale(), emailLeadToOwner(), esc(), leadEmail(), oneLine(), RECEIVED, { getOwnerById, getPreferredLocale, query, sendAuditedMail }, LEAD (+9 more)

### Community 6 - "Community 6"
Cohesion: 0.15
Nodes (13): markElement(), markImage(), og, servedLive(), GET(), h, SITE, GET() (+5 more)

### Community 7 - "Community 7"
Cohesion: 0.16
Nodes (14): clientIp(), Lead, OWN_ERRORS, PER_DAY, PER_SITE, readBody(), Why, hit() (+6 more)

### Community 8 - "Community 8"
Cohesion: 0.14
Nodes (8): db, GET(), redis, query, lazyRedis, redis, probe, readiness

### Community 9 - "Community 9"
Cohesion: 0.15
Nodes (8): Tracker(), classifyLink(), CLICK_TARGETS, ClickTarget, CONTACT_TARGETS, isMap(), SOCIAL, WHATSAPP

### Community 10 - "Community 10"
Cohesion: 0.32
Nodes (6): { after, insertShowcaseLead, siteForHost, hit, emailLeadToOwner, visitForLead }, form(), headers(), json(), SAVED, SITE

### Community 11 - "Community 11"
Cohesion: 0.25
Nodes (4): { baseConfig, withI18n }, config, PREVIEW_HEADERS, SECURITY_HEADERS

### Community 12 - "Community 12"
Cohesion: 0.25
Nodes (7): compilerOptions, paths, exclude, extends, include, @/*, @showcase/*

### Community 13 - "Community 13"
Cohesion: 0.40
Nodes (5): h, html(), PAGE, props(), SITE

### Community 15 - "Community 15"
Cohesion: 0.40
Nodes (3): VIEW, { recordBeacon, siteForHost, hit }, SITE

### Community 22 - "Community 22"
Cohesion: 0.50
Nodes (3): exclude, extends, include

## Knowledge Gaps
- **95 isolated node(s):** `viewport`, `WHY`, `data`, `doc`, `CompiledSection` (+90 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `controlPlanePool()` connect `Community 1` to `Community 8`, `Community 5`, `Community 7`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._
- **Why does `ShowcaseSiteRow` connect `Community 4` to `Community 0`, `Community 2`, `Community 3`, `Community 5`, `Community 6`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Why does `classifyLink()` connect `Community 9` to `Community 1`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `currentSite` (e.g. with `ShowcaseAccessibilityPage()` and `robots()`) actually correct?**
  _`currentSite` has 6 INFERRED edges - model-reasoned connections that need verification._
- **Are the 2 inferred relationships involving `shareImage()` (e.g. with `GET()` and `GET()`) actually correct?**
  _`shareImage()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `viewport`, `WHY`, `data` to the rest of the system?**
  _95 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.0650103519668737 - nodes in this community are weakly interconnected._