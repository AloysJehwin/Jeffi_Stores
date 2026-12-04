# ai-platform

AI gateway and SDK. See `README.md`.

House rules: `docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

- Provider calls belong here (and in voice-service); everything else goes through the gateway.

## Code graph

In the monorepo or the assembled Jeffi-ERP workspace, from its root:

- first `npm run graphify -- query ai-platform "<question>"` (this code and what it reaches out to);
- for paths across services, or who uses something here, `graphify query "<question>"` on the merged graph;
- after changing code here, `npm run graphify:update -- ai-platform`.

With only this repository: `graphify query "<question>"` reads `graphify-out/graph.json`, written by the export. Don't edit it.
