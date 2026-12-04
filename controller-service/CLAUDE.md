# controller-service

Platform control plane (Next.js): tenants, provisioning, plans, billing and the ecom portal.

House rules: `docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

- Every admin route and server action here checks the caller; changes need a `:write` scope.
- Control-plane tables live in `database/control-plane/`.

## Code graph

In the monorepo or the assembled Jeffi-ERP workspace, from its root:

- first `npm run graphify -- query controller "<question>"` (this code and what it reaches out to);
- for paths across services, or who uses something here, `graphify query "<question>"` on the merged graph;
- after changing code here, `npm run graphify:update -- controller`.

With only this repository: `graphify query "<question>"` reads `graphify-out/graph.json`, written by the export. Don't edit it.
