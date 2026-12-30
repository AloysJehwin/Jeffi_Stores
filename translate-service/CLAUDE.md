# translate-service

Machine translation: IndicTrans2 (distilled, on CTranslate2, CPU) behind `translate_service.py` on port 8870, the
`translate` Deployment on the Razer box, reached through the AI gateway's `/v1/translate`.

House rules: `infra/docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

- Built on the box with this folder as the build context (`infra/deploy/ai-platform/overlays/razer/host/ai-gateway-release.sh`); the manifests are in
  `infra/deploy/ai-platform/`.
- The checkpoints are gated on Hugging Face: the build needs the token in `/etc/jeffi/hf_token` on the box, and
  translation is left out of a release without it.
