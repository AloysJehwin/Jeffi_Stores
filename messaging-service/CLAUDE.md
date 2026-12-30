# messaging-service

WhatsApp, SMS, email and push messaging: templates, sending and delivery tracking.

House rules: `infra/docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

- Every route is referenced by one of this service's tests (`npm run check:service-routes`).

## Code map

In the monorepo or the assembled Jeffi-ERP workspace, from its root:

- first `npm run graphify -- query messaging "<question>"` (this code and what it reaches out to; the first query fetches the map);
- who uses something from here, in any other service: `npm run graphify -- uses "<name>"`;
- the map follows `main`, rebuilt by CI after every merge: `npm run graphify:fetch` brings the new one (in the workspace, `git pull` in this repository). It is never built on the laptop or committed.

With only this repository: `graphify query "<question>"` reads `graphify-out/graph.json`, written by the export. Don't edit it.
