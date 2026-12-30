# The look check's camera: Node and Debian's Chromium, no npm packages. Built from this folder:
#   docker build -t jeffi-stores-look-camera controller-service/look-camera
# Nothing builds or runs it yet (infra/deploy/k8s/platform/48-look-camera.yaml is outside the kustomization).
FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium fonts-noto-core fonts-noto-color-emoji fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY chrome.mjs server.mjs ./
ENV NODE_ENV=production PORT=8790 LOOK_CHROME=/usr/bin/chromium
USER node
EXPOSE 8790
CMD ["node", "server.mjs"]
