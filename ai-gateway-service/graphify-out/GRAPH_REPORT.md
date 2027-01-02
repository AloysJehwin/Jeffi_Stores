# Graph Report - ai-gateway-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 1268 nodes · 3127 edges · 51 communities (42 shown, 9 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 18 edges (avg confidence: 0.8)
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

## God Nodes (most connected - your core abstractions)
1. `AzureProvider` - 38 edges
2. `ProviderRegistry` - 38 edges
3. `WsConn` - 34 edges
4. `LiveSession` - 25 edges
5. `AiChatRequest` - 25 edges
6. `ReplicateProvider` - 21 edges
7. `cfg()` - 21 edges
8. `MediaProvider` - 20 edges
9. `options()` - 20 edges
10. `ProviderError` - 19 edges

## Surprising Connections (you probably didn't know these)
- `privateKey()` --calls--> `existsSync`  [INFERRED]
  ai-gateway-service/scripts/local-wif-token.mjs → infra/shared/tenancy/tests/pools.test.ts
- `privateKey()` --calls--> `readFileSync`  [INFERRED]
  ai-gateway-service/scripts/local-wif-token.mjs → infra/shared/tenancy/tests/pools.test.ts
- `OllamaChatResult` --references--> `AiToolCall`  [EXTRACTED]
  ai-gateway-service/gateway/src/providers/ollama.ts → ai-gateway-service/sdk/types.ts
- `advanceLocked()` --calls--> `advanceVideoJob()`  [EXTRACTED]
  ai-gateway-service/gateway/src/server.ts → ai-gateway-service/gateway/src/media.ts
- `cached()` --calls--> `semanticGet()`  [EXTRACTED]
  ai-gateway-service/gateway/src/server.ts → ai-gateway-service/gateway/src/cache/semantic.ts

## Import Cycles
- None detected.

## Communities (51 total, 9 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.05
Nodes (65): AnthropicChatResult, AzureChatResult, ChatChoice, ChatResponse, DEFAULT_VOICES, defaultVoice(), DeploymentLists, escapeXml() (+57 more)

### Community 1 - "Community 1"
Cohesion: 0.06
Nodes (44): GEMINI_IMAGE_ASPECTS, GenCandidate, GenPart, GenResponse, GoogleProvider, IMAGEN_ASPECTS, ImagenPrediction, ImagenResponse (+36 more)

### Community 2 - "Community 2"
Cohesion: 0.06
Nodes (26): AzureProvider, speechContentType(), CODECS, DEFAULT_SPEAKERS, hardSplit(), joinWav(), SARVAM_STT_MODELS, SARVAM_TTS_MODELS (+18 more)

### Community 3 - "Community 3"
Cohesion: 0.05
Nodes (40): registry, BUILTIN_AI_PROVIDERS, CustomProvider, CustomProviderFactory, REGISTRY_ADAPTERS, RegistryAdapter, RegistryAdapterConfig, RegistryCapability (+32 more)

### Community 4 - "Community 4"
Cohesion: 0.06
Nodes (60): AUDIO_MIMES, audioDurationSeconds(), estimateSeconds(), failure(), FORMATS, handleSpeak(), handleTranscribe(), language() (+52 more)

### Community 5 - "Community 5"
Cohesion: 0.05
Nodes (26): describe(), isNetworkError(), NET_CODES, OllamaPool, OllamaUnavailableError, PoolOptions, PoolStatus, ollamaVisionAt() (+18 more)

### Community 6 - "Community 6"
Cohesion: 0.07
Nodes (35): REGISTRY_CAPABILITIES, ActiveCapability, ActiveProvider, ActiveProvidersResponse, AiChatResponse, EnrichResponse, ACTIVE_CAPABILITIES, activeProviders() (+27 more)

### Community 7 - "Community 7"
Cohesion: 0.05
Nodes (39): customImageProviders(), customSttProviders(), customTtsProviders(), advanceLocked(), azureAudio, choiceDeps, CODED, codedImage (+31 more)

### Community 8 - "Community 8"
Cohesion: 0.08
Nodes (29): parsePexels(), PexelsPhoto, PexelsProvider, ORIENTATION, parsePixabay(), PixabayHit, PixabayProvider, StockProvider (+21 more)

### Community 9 - "Community 9"
Cohesion: 0.06
Nodes (34): dependencies, @anthropic-ai/sdk, bullmq, ioredis, pg, devDependencies, tsx, @types/node (+26 more)

### Community 10 - "Community 10"
Cohesion: 0.10
Nodes (30): ModelChoice, advanceVideoJob(), clamp(), clampDim(), CutoutError, cutoutImages(), dropped, handleImageGenerate() (+22 more)

### Community 11 - "Community 11"
Cohesion: 0.08
Nodes (26): StartOptions, AudioUsage, ChatWsClientMessage, EnrichRequest, GeneratedImageRef, ImageGenerateRequest, ImageGenerateResponse, ImageUsage (+18 more)

### Community 12 - "Community 12"
Cohesion: 0.19
Nodes (25): absolute(), aiChat(), aiChatStream(), cfg(), embed(), fileHeaders(), generateImage(), generateVideo() (+17 more)

### Community 13 - "Community 13"
Cohesion: 0.12
Nodes (23): audioInput(), audioStreamEnd(), DEFAULT_MODELS, durationMs(), LIVE_PROVIDER_ORDER, liveLanguage(), ms(), parseStart() (+15 more)

### Community 14 - "Community 14"
Cohesion: 0.15
Nodes (20): liveModels(), liveOrder(), upstreamUrl(), rejectEnrichment(), handleUpgrade(), FakeLive, FakeLiveOptions, startFakeLive() (+12 more)

### Community 15 - "Community 15"
Cohesion: 0.11
Nodes (20): anthropicAvailable(), chatRoute(), defaultTextOrder(), handleVideoStart(), IMAGE_PROVIDER_ORDER, imageOrder(), parseImageProviders(), parseVideoOrder() (+12 more)

### Community 16 - "Community 16"
Cohesion: 0.16
Nodes (21): SttProvider, TtsProvider, OcrProviderName, ProvidersResponse, ProviderStatus, SttProviderName, TextProviderName, TtsProviderName (+13 more)

### Community 17 - "Community 17"
Cohesion: 0.16
Nodes (18): CacheEmbedder, semanticGet(), semanticKey, semanticSet(), EmbedProviderName, EmbedRequest, EmbedResponse, defaultEmbedProvider() (+10 more)

### Community 18 - "Community 18"
Cohesion: 0.16
Nodes (15): isStrings(), parseTranslateRequest(), runTranslate(), TranslateError, translateProbe, isStrings(), parseTransliterateRequest(), runTransliterate() (+7 more)

### Community 19 - "Community 19"
Cohesion: 0.16
Nodes (11): VideoAspect, VideoJobResponse, VideoJobStatus, VideoProviderName, VideoUsage, VideoRouterDeps, KEY(), MemoryVideoJobStore (+3 more)

### Community 20 - "Community 20"
Cohesion: 0.10
Nodes (20): App wiring, Auth, Chosen provider and model, Deploy (Razer, k3s), GPU guard (Razer only), Images and video, @jeffi/ai-platform, LLM cache (+12 more)

### Community 22 - "Community 22"
Cohesion: 0.12
Nodes (16): base(), CACHE, clientFor(), clients, ContentBlockParam, Message, MessageParam, Params (+8 more)

### Community 23 - "Community 23"
Cohesion: 0.17
Nodes (11): sockets, closePayload(), encodeFrame(), FrameError, FrameParser, Message, OP, text() (+3 more)

### Community 25 - "Community 25"
Cohesion: 0.15
Nodes (16): cacheKey(), kvGet(), kvSet(), BY_HINT, CachePolicy, DEFAULT, policyFor(), plainChat() (+8 more)

### Community 26 - "Community 26"
Cohesion: 0.14
Nodes (15): OCR_MIMES, OcrError, OcrHealth, OcrMime, paddle(), parseOcrRequest(), runOcr(), runVision() (+7 more)

### Community 27 - "Community 27"
Cohesion: 0.16
Nodes (12): loadConfig(), SdkConfig, configure(), ChatWsServerEvent, LiveStart, ChatClient, dial(), WsCtor (+4 more)

### Community 28 - "Community 28"
Cohesion: 0.18
Nodes (5): ChatWsUsage, ChatContext, ChatSession, ChatSessionDeps, SessionHub

### Community 29 - "Community 29"
Cohesion: 0.15
Nodes (13): embedAt(), estimateTokens(), ollamaCapabilities(), ollamaChat(), OllamaChatResult, ollamaEmbed(), ollamaInstalledModels(), ollamaPool (+5 more)

### Community 30 - "Community 30"
Cohesion: 0.17
Nodes (11): AzureConfig, CONFIG, ACRONYMS, InstalledModels, LABELS, modelLabel(), ProviderModels, razerModels() (+3 more)

### Community 31 - "Community 31"
Cohesion: 0.13
Nodes (14): description, engines, node, license, name, overrides, semver, private (+6 more)

### Community 32 - "Community 32"
Cohesion: 0.20
Nodes (9): PNG, MediaProvider, ImageProviderName, createFileStore(), ImageRouterDeps, createVideoJobStore(), deps(), FakeRedis (+1 more)

### Community 33 - "Community 33"
Cohesion: 0.14
Nodes (13): compilerOptions, esModuleInterop, lib, module, moduleResolution, outDir, resolveJsonModule, rootDir (+5 more)

### Community 34 - "Community 34"
Cohesion: 0.20
Nodes (7): UsageMetadata, Details, LiveMeter, n(), split(), LiveUsageUnit, round()

### Community 35 - "Community 35"
Cohesion: 0.15
Nodes (12): compilerOptions, declaration, esModuleInterop, lib, module, moduleResolution, outDir, skipLibCheck (+4 more)

### Community 36 - "Community 36"
Cohesion: 0.23
Nodes (8): drain(), sleep(), within(), DrainParts, redacted(), scrub(), shutdownOnSignals(), state

### Community 38 - "Community 38"
Cohesion: 0.29
Nodes (4): FileRecord, FileStore, MemoryFileStore, RedisFileStore

### Community 39 - "Community 39"
Cohesion: 0.17
Nodes (11): closeQueue(), connection, DEFAULT_OPTS, events, JobData, JobKind, pendingWaiters(), queue (+3 more)

### Community 40 - "Community 40"
Cohesion: 0.22
Nodes (10): anthropicModels(), AZ, ClaudeEffort, claudeModelForHint(), deployments(), effort(), parseList(), parseUrls() (+2 more)

### Community 41 - "Community 41"
Cohesion: 0.31
Nodes (9): anthropicChat(), anthropicVision(), buildParams(), describe(), fromAnthropic(), requireClient(), claudeModelFor(), anthropicUsage() (+1 more)

### Community 42 - "Community 42"
Cohesion: 0.28
Nodes (8): b64(), [cmd, flag], KEY, mint(), privateKey(), TOKEN, existsSync, readFileSync

### Community 44 - "Community 44"
Cohesion: 0.47
Nodes (4): authorized(), digest(), OPEN_PATHS, parseTokens()

### Community 45 - "Community 45"
Cohesion: 0.47
Nodes (6): anthropicConfigured(), ocrStatus(), queueHealth(), readiness(), report(), textReady()

## Knowledge Gaps
- **285 isolated node(s):** `Code map`, `registry`, `PNG`, `description`, `node` (+280 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AzureProvider` connect `Community 2` to `Community 0`, `Community 1`, `Community 30`, `Community 7`?**
  _High betweenness centrality (0.043) - this node is a cross-community bridge._
- **Why does `WsConn` connect `Community 24` to `Community 13`, `Community 14`, `Community 21`, `Community 23`, `Community 28`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **Why does `LiveSession` connect `Community 21` to `Community 34`, `Community 7`, `Community 11`, `Community 13`, `Community 14`, `Community 24`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **What connects `Code map`, `registry`, `PNG` to the rest of the system?**
  _285 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.05170998632010944 - nodes in this community are weakly interconnected._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.05886075949367089 - nodes in this community are weakly interconnected._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.056576576576576575 - nodes in this community are weakly interconnected._