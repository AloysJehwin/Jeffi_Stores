# infra/shared/store-core

Shared core of the Next.js apps: UI components, domain logic, database access, auth and middleware.

House rules: `infra/docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

- It imports no app. A change here reaches several apps: regenerate `infra/scripts/component-owners.json`.
- Work that outlives the answer (a mail, a sync) runs through `after()` in the store's own context, as `afterResponse` in `src/lib/support/agent` does. A promise left running by itself can't read the request once `after()` work starts: it loses the store and speaks as the platform.
- Tailwind scans `src/components` (and, except in admin, `src/lib/site/code`): a class written elsewhere gets no CSS.

## Code map

In the monorepo or the assembled Jeffi-ERP workspace, from its root:

- first `npm run graphify -- query store-core "<question>"` (this code and what it reaches out to; the first query fetches the map);
- who uses something from here, in any other service: `npm run graphify -- uses "<name>"`;
- the map follows `main`, rebuilt by CI after every merge: `npm run graphify:fetch` brings the new one (in the workspace, `git pull` in this repository). It is never built on the laptop or committed.

With only this repository: `graphify query "<question>"` reads `graphify-out/graph.json`, written by the export. Don't edit it.
