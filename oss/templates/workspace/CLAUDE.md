# %%repo%%

Managed from %%upstream%% (oss/templates); changes here are overwritten by the next export.

`node oss/assemble.mjs` clones every Jeffi ERP repo into place, giving the layout of the monorepo. Each service folder has its own `CLAUDE.md`.

- House rules: `docs/CODE_STYLE.md`. Check a repository's change with `node scripts/check-conventions.mjs --repo <name>`.
- Ask the code map before grepping: `npm run graphify -- query <service> "<question>"`. Each service repo ships its map in `graphify-out/`, refreshed by the export; don't edit it, and `git pull` in that repository brings the new one.
- Who uses something, across services: `npm run graphify -- uses "<name>"` reads every repo's map. Other questions across services: `npm run graphify -- query all "<question>"`. Don't build maps here: they are made upstream, after each merge.
