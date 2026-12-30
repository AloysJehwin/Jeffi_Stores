# picture-service

The image server on the Razer box: `sd_server.py` (an Automatic1111-compatible subset over diffusers and
SDXL-Turbo, on :7860) for the AI gateway's `razer` image provider. `razer-sd.service` runs it from
`/opt/razer-sd` with its own venv.

House rules: `infra/docs/CODE_STYLE.md` at the repository root; `npm run check:conventions` before committing.

- No build and no release script: a change is copied to the box by hand (`sd_server.py` into `/opt/razer-sd/`,
  the unit into systemd), then `systemctl restart razer-sd`.
- It shares the GPU with Ollama; the GPU guard (`infra/deploy/ai-platform/overlays/razer/host/ollama-gpu-guard.sh`)
  counts it as one of its own.
