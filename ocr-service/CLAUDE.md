# ocr-service

The document reader: PaddleOCR (PP-OCRv5, CPU) behind `ocr_service.py` on port 8866, the `paddleocr` Deployment on the
Razer box. The AI gateway forwards OCR to it; KYB reads documents through the gateway.

House rules: `infra/docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

- Built on the box with this folder as the build context (`infra/deploy/ai-platform/overlays/razer/host/ai-gateway-release.sh`); the manifests are in
  `infra/deploy/ai-platform/`. No registry: the image goes straight into k3s containerd.
- The models are fetched at build time, so the pod runs with no network. `sample.png` is the release's smoke test.

## Code map

In the monorepo or the assembled Jeffi-ERP workspace, from its root:

- first `npm run graphify -- query ocr "<question>"` (this code and what it reaches out to; the first query fetches the map);
- who uses something from here, in any other service: `npm run graphify -- uses "<name>"`;
- the map follows `main`, rebuilt by CI after every merge: `npm run graphify:fetch` brings the new one (in the workspace, `git pull` in this repository). It is never built on the laptop or committed.

With only this repository: `graphify query "<question>"` reads `graphify-out/graph.json`, written by the export. Don't edit it.
