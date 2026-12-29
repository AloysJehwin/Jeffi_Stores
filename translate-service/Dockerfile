# Machine translation sidecar (IndicTrans2 distilled on CTranslate2, CPU, x86_64) serving translate_service.py on
# :8870. Built on the Razer box from ai-platform/ like PaddleOCR (deploy/overlays/razer/host/ai-gateway-release.sh):
#   buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile=translate \
#     --secret id=hf_token,src=<file with a Hugging Face token> \
#     --output type=image,name=docker.io/jeffi/translate:latest,unpack=true
# The checkpoints are gated and fetched at build time, so the pod starts and runs with no network and no token.
FROM python:3.12.16-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HOME=/home/mt \
    MT_MODELS_DIR=/home/mt/models

RUN apt-get update \
 && apt-get install -y --no-install-recommends libgomp1 \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 10001 --create-home --home-dir /home/mt --shell /usr/sbin/nologin mt

WORKDIR /app
COPY translate/requirements.txt translate/requirements-nodeps.txt ./
# The freeze goes to the build log: exactly what this image runs.
RUN pip install -r requirements.txt && pip install --no-deps -r requirements-nodeps.txt && pip freeze

# Transliteration (IndicXlit) is opt-in: build with WITH_XLIT=1 (about 1 GB more image and memory).
ARG WITH_XLIT=0
COPY translate/requirements-xlit.txt ./
RUN if [ "$WITH_XLIT" = "1" ]; then pip install -r requirements-xlit.txt; fi

USER 10001
COPY translate/translate_service.py ./
# Downloads the checkpoints into MT_MODELS_DIR and translates both ways: a broken install fails the build here,
# never in the pod. The token is a build secret, never part of a layer.
RUN --mount=type=secret,id=hf_token,uid=10001 python translate_service.py --fetch
RUN python translate_service.py --warmup
RUN if [ "$WITH_XLIT" = "1" ]; then XLIT_ENABLED=1 python translate_service.py --fetch-xlit; fi

ENV HF_HUB_OFFLINE=1
EXPOSE 8870
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8870/health', timeout=4)"]
CMD ["uvicorn", "translate_service:app", "--host", "0.0.0.0", "--port", "8870", "--no-access-log"]
