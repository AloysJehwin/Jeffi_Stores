# %%repo%%

Managed from %%upstream%% (oss/templates); changes here are overwritten by the next export.

`node oss/assemble.mjs` clones every Jeffi ERP repo into place, giving the layout of the monorepo. Each service folder has its own `CLAUDE.md`.

- House rules: `docs/CODE_STYLE.md`. Check a repository's change with `node scripts/check-conventions.mjs --repo <name>`.
- Ask the graph before grepping: `npm run graphify -- query <service> "<question>"`. Each service repo ships its graph in `graphify-out/`; don't edit it.
- For questions across services, build the merged graph once with `npm run graphify:update -- all` (no API key), then `graphify query "<question>"`. After changing code, `npm run graphify:update`.
