# voice-service

Real-time AI calling (Python), driven by the controller. See `README.md`.

House rules: `docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

## Code graph

In the monorepo or the assembled Jeffi-ERP workspace, from its root:

- first `npm run graphify -- query voice "<question>"` (this code and what it reaches out to);
- for paths across services, or who uses something here, `graphify query "<question>"` on the merged graph;
- after changing code here, `npm run graphify:update -- voice`.

With only this repository: `graphify query "<question>"` reads `graphify-out/graph.json`, written by the export. Don't edit it.
