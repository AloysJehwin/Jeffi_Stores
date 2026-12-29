# ocr-service

The document reader: PaddleOCR (PP-OCRv5, CPU) behind `ocr_service.py` on port 8866, the `paddleocr` Deployment on the
Razer box. The AI gateway forwards OCR to it; KYB reads documents through the gateway.

House rules: `infra/docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

- Built on the box with this folder as the build context (`infra/deploy/ai-platform/overlays/razer/host/ai-gateway-release.sh`); the manifests are in
  `infra/deploy/ai-platform/`. No registry: the image goes straight into k3s containerd.
- The models are fetched at build time, so the pod runs with no network. `sample.png` is the release's smoke test.
