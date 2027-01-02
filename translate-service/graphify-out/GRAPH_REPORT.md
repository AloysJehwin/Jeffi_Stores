# Graph Report - translate-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 46 nodes · 75 edges · 10 communities (6 shown, 4 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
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

## God Nodes (most connected - your core abstractions)
1. `translate()` - 10 edges
2. `_model()` - 6 edges
3. `_run()` - 6 edges
4. `transliterate()` - 6 edges
5. `_around()` - 5 edges
6. `has_letter()` - 5 edges
7. `_indic()` - 4 edges
8. `translate_route()` - 4 edges
9. `unpack()` - 4 edges
10. `warmup()` - 4 edges

## Surprising Connections (you probably didn't know these)
- `_around()` --calls--> `_run()`  [EXTRACTED]
  translate-service/translate_service.py → translate-service/translate_service.py  _Bridges community 6 → community 1_
- `translate()` --calls--> `_around()`  [EXTRACTED]
  translate-service/translate_service.py → translate-service/translate_service.py  _Bridges community 6 → community 4_
- `transliterate()` --calls--> `has_letter()`  [EXTRACTED]
  translate-service/translate_service.py → translate-service/translate_service.py  _Bridges community 6 → community 2_
- `warmup()` --calls--> `has_letter()`  [EXTRACTED]
  translate-service/translate_service.py → translate-service/translate_service.py  _Bridges community 6 → community 9_
- `translate()` --calls--> `kept_pattern()`  [EXTRACTED]
  translate-service/translate_service.py → translate-service/translate_service.py  _Bridges community 7 → community 4_

## Import Cycles
- None detected.

## Communities (10 total, 4 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.33
Nodes (6): BaseModel, supported(), translate_route(), TranslateRequest, transliterate_route(), TransliterateRequest

### Community 1 - "Community 1"
Cohesion: 0.25
Nodes (9): _indic(), _madlad(), _model(), _processor_class(), (translator, source tokenizer, target tokenizer), loaded once. Call with _lock h, IndicTransToolkit's processor module alone: the package's own __init__ imports t, Raw model output, one per line. Between two Indian languages it goes through Eng, _run() (+1 more)

### Community 2 - "Community 2"
Cohesion: 0.29
Nodes (7): fetch_xlit(), _preload(), The IndicXlit engine for every language it serves, built once. Call with _lock h, Romanised segments in `lang`'s script. Segments with no letters are returned as, Build time: build the engine so its checkpoints download into the image, and tra, transliterate(), _xlit_engine()

### Community 3 - "Community 3"
Cohesion: 0.50
Nodes (5): fetch(), _hf_token(), Path, Keep the CTranslate2 model and the SentencePiece files from a checkpoint archive, unpack()

### Community 4 - "Community 4"
Cohesion: 0.50
Nodes (4): protect(), Swap kept text for ID tokens the model was trained to copy. Returns (text, origi, sentences(), translate()

### Community 6 - "Community 6"
Cohesion: 0.67
Nodes (3): _around(), has_letter(), Fallback when an ID token was lost: translate only the words between the kept on

## Knowledge Gaps
- **1 isolated node(s):** `Code map`
  These have ≤1 connection - possible missing edges or undocumented components.
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `unpack()` connect `Community 3` to `Community 0`?**
  _High betweenness centrality (0.061) - this node is a cross-community bridge._
- **Why does `transliterate()` connect `Community 2` to `Community 0`, `Community 6`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Why does `translate()` connect `Community 4` to `Community 0`, `Community 1`, `Community 6`, `Community 7`, `Community 8`, `Community 9`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **What connects `Code map`, `Swap kept text for ID tokens the model was trained to copy. Returns (text, origi`, `The originals put back, or None when the model lost one.` to the rest of the system?**
  _13 weakly-connected nodes found - possible documentation gaps or missing edges._