# translate-service

Machine translation: IndicTrans2 (distilled, on CTranslate2, CPU) behind `translate_service.py` on port 8870, the
`translate` Deployment on the Razer box, reached through the AI gateway's `/v1/translate`.

House rules: `infra/docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

- Built on the box with this folder as the build context (`infra/deploy/ai-platform/overlays/razer/host/ai-gateway-release.sh`); the manifests are in
  `infra/deploy/ai-platform/`.
- The checkpoints are gated on Hugging Face: the build needs the token in `/etc/jeffi/hf_token` on the box, and
  translation is left out of a release without it.

## Code map

In the monorepo or the assembled Jeffi-ERP workspace, from its root:

- first `npm run graphify -- query translate "<question>"` (this code and what it reaches out to; the first query fetches the map);
- who uses something from here, in any other service: `npm run graphify -- uses "<name>"`;
- the map follows `main`, rebuilt by CI after every merge: `npm run graphify:fetch` brings the new one (in the workspace, `git pull` in this repository). It is never built on the laptop or committed.

With only this repository: `graphify query "<question>"` reads `graphify-out/graph.json`, written by the export. Don't edit it.
