# Graph Report - ocr-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 44 nodes · 61 edges · 9 communities (7 shown, 2 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 1 edges (avg confidence: 0.8)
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

## God Nodes (most connected - your core abstractions)
1. `FakeOcr` - 11 edges
2. `b64()` - 7 edges
3. `_ocr_buffer()` - 6 edges
4. `_load()` - 4 edges
5. `warmup()` - 4 edges
6. `get_ocr()` - 3 edges
7. `ocr()` - 3 edges
8. `OcrRequest` - 3 edges
9. `_page_lines()` - 3 edges
10. `test_ocr_reads_the_sample_image()` - 3 edges

## Surprising Connections (you probably didn't know these)
- `client()` --calls--> `TestClient`  [INFERRED]
  ocr-service/tests/conftest.py → infra/tests/voice-e2e/tests/test_stub_controller.py

## Import Cycles
- None detected.

## Communities (9 total, 2 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.38
Nodes (4): get_ocr(), _load(), _preload(), Build the pipeline once. Call with _lock held.

### Community 1 - "Community 1"
Cohesion: 0.29
Nodes (5): FakeOcr, Stands in for the PaddleOCR pipeline: yields canned pages and records the file i, test_health_ready_probe_is_503_until_the_model_is_loaded(), test_ocr_400s_on_bad_base64(), test_ocr_reports_no_text()

### Community 2 - "Community 2"
Cohesion: 0.33
Nodes (4): TestClient, client(), The service module with its model state reset (no model is loaded unless a test, svc()

### Community 4 - "Community 4"
Cohesion: 0.40
Nodes (5): b64(), test_ocr_reads_text_from_the_sample_with_the_real_model(), test_ocr_reads_the_sample_image(), test_ocr_rejects_an_unsupported_mime(), test_ocr_stops_at_max_pages()

### Community 5 - "Community 5"
Cohesion: 0.50
Nodes (4): _ocr_buffer(), _page_lines(), Write buf to a temp file and OCR it: one list of (text, score) per page, at most, (text, score) for each non-empty line read on one page.

### Community 6 - "Community 6"
Cohesion: 0.67
Nodes (3): BaseModel, ocr(), OcrRequest

### Community 8 - "Community 8"
Cohesion: 0.67
Nodes (3): main(), Fetch the models and read the sample as a PNG and as a PDF, so a broken install, warmup()

## Knowledge Gaps
- **2 isolated node(s):** `Code map`, `TestClient`
  These have ≤1 connection - possible missing edges or undocumented components.
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `FakeOcr` connect `Community 1` to `Community 3`, `Community 4`?**
  _High betweenness centrality (0.060) - this node is a cross-community bridge._
- **Why does `_ocr_buffer()` connect `Community 5` to `Community 0`, `Community 8`, `Community 6`?**
  _High betweenness centrality (0.027) - this node is a cross-community bridge._
- **Why does `_load()` connect `Community 0` to `Community 5`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
- **What connects `Code map`, `Write buf to a temp file and OCR it: one list of (text, score) per page, at most`, `Fetch the models and read the sample as a PNG and as a PDF, so a broken install` to the rest of the system?**
  _8 weakly-connected nodes found - possible documentation gaps or missing edges._