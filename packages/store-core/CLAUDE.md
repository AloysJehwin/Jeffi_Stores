# packages/store-core

Shared core of the Next.js apps: UI components, domain logic, database access, auth and middleware.

House rules: `docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

- It imports no app. A change here reaches several apps: regenerate `scripts/component-owners.json`.
- Tailwind scans `src/components` (and, except in admin, `src/lib/site/code`): a class written elsewhere gets no CSS.

## Code graph

In the monorepo or the assembled Jeffi-ERP workspace, from its root:

- first `npm run graphify -- query store-core "<question>"` (this code and what it reaches out to);
- for paths across services, or who uses something here, `graphify query "<question>"` on the merged graph;
- after changing code here, `npm run graphify:update -- store-core`.

With only this repository: `graphify query "<question>"` reads `graphify-out/graph.json`, written by the export. Don't edit it.
