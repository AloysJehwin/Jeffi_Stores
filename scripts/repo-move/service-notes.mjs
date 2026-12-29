// CLAUDE.md for the services that had none of their own before the move (they were folders of ai-platform/).
// Written only where the file is missing.
const RULES = 'House rules: `infra/docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.'
const BOX = '`infra/deploy/ai-platform/overlays/razer/host/ai-gateway-release.sh`'

export const SERVICE_NOTES = {
  'ocr-service/CLAUDE.md': `# ocr-service

The document reader: PaddleOCR (PP-OCRv5, CPU) behind \`ocr_service.py\` on port 8866, the \`paddleocr\` Deployment on the
Razer box. The AI gateway forwards OCR to it; KYB reads documents through the gateway.

${RULES}

- Built on the box with this folder as the build context (${BOX}); the manifests are in
  \`infra/deploy/ai-platform/\`. No registry: the image goes straight into k3s containerd.
- The models are fetched at build time, so the pod runs with no network. \`sample.png\` is the release's smoke test.
`,
  'translate-service/CLAUDE.md': `# translate-service

Machine translation: IndicTrans2 (distilled, on CTranslate2, CPU) behind \`translate_service.py\` on port 8870, the
\`translate\` Deployment on the Razer box, reached through the AI gateway's \`/v1/translate\`.

${RULES}

- Built on the box with this folder as the build context (${BOX}); the manifests are in
  \`infra/deploy/ai-platform/\`.
- The checkpoints are gated on Hugging Face: the build needs the token in \`/etc/jeffi/hf_token\` on the box, and
  translation is left out of a release without it.
`,
  'picture-service/CLAUDE.md': `# picture-service

The image server on the Razer box: \`sd_server.py\` (an Automatic1111-compatible subset over diffusers and
SDXL-Turbo, on :7860) for the AI gateway's \`razer\` image provider. \`razer-sd.service\` runs it from
\`/opt/razer-sd\` with its own venv.

${RULES}

- No build and no release script: a change is copied to the box by hand (\`sd_server.py\` into \`/opt/razer-sd/\`,
  the unit into systemd), then \`systemctl restart razer-sd\`.
- It shares the GPU with Ollama; the GPU guard (\`infra/deploy/ai-platform/overlays/razer/host/ollama-gpu-guard.sh\`)
  counts it as one of its own.
`,
}
