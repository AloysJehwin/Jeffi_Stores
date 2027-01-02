# Graph Report - picture-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 15 nodes · 22 edges · 5 communities (2 shown, 3 thin omitted)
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

## God Nodes (most connected - your core abstractions)
1. `run()` - 8 edges
2. `Req` - 5 edges
3. `encode()` - 3 edges
4. `fit()` - 3 edges
5. `i2i()` - 3 edges
6. `t2i()` - 3 edges
7. `Image` - 2 edges
8. `turbo_steps()` - 2 edges
9. `picture-service` - 1 edges
10. `Largest multiple-of-8 size within MAX_SIDE that keeps the aspect ratio.` - 1 edges

## Surprising Connections (you probably didn't know these)
- `run()` --calls--> `fit()`  [EXTRACTED]
  picture-service/sd_server.py → picture-service/sd_server.py  _Bridges community 4 → community 2_
- `i2i()` --calls--> `run()`  [EXTRACTED]
  picture-service/sd_server.py → picture-service/sd_server.py  _Bridges community 0 → community 2_
- `run()` --calls--> `turbo_steps()`  [EXTRACTED]
  picture-service/sd_server.py → picture-service/sd_server.py  _Bridges community 2 → community 1_

## Import Cycles
- None detected.

## Communities (5 total, 3 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.50
Nodes (4): BaseModel, i2i(), Req, t2i()

### Community 2 - "Community 2"
Cohesion: 1.00
Nodes (3): Image, encode(), run()

## Knowledge Gaps
- **1 isolated node(s):** `picture-service`
  These have ≤1 connection - possible missing edges or undocumented components.
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `run()` connect `Community 2` to `Community 0`, `Community 1`, `Community 4`?**
  _High betweenness centrality (0.212) - this node is a cross-community bridge._
- **Why does `Req` connect `Community 0` to `Community 1`, `Community 2`?**
  _High betweenness centrality (0.125) - this node is a cross-community bridge._
- **Why does `fit()` connect `Community 4` to `Community 1`, `Community 2`?**
  _High betweenness centrality (0.121) - this node is a cross-community bridge._
- **What connects `picture-service`, `Largest multiple-of-8 size within MAX_SIDE that keeps the aspect ratio.` to the rest of the system?**
  _2 weakly-connected nodes found - possible documentation gaps or missing edges._