ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.client.json vite.config.ts index.html ./
COPY src/client ./src/client
COPY src/shared ./src/shared
COPY public ./public
RUN npm run build

FROM ${NODE_IMAGE} AS runtime
# Set by CI from the release tag; shown in Settings.
ARG PLATAI_VERSION=dev
ENV NODE_ENV=production \
    PLATAI_VERSION=${PLATAI_VERSION} \
    PLATAI_HOST=0.0.0.0 \
    PLATAI_PORT=3192 \
    PLATAI_DATA_DIR=/data
WORKDIR /app
LABEL org.opencontainers.image.title="Platai" \
      org.opencontainers.image.description="Self-hosted recipes, meal planning, pantry and grocery lists" \
      org.opencontainers.image.source="https://github.com/sette7blo/platai"
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --ignore-scripts \
    && npm cache clean --force \
    && mkdir -p /data \
    && chown node:node /data
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY scripts/docker-healthcheck.mjs ./scripts/docker-healthcheck.mjs
COPY --from=build /app/dist/client ./dist/client
USER node
EXPOSE 3192
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "scripts/docker-healthcheck.mjs"]
CMD ["node", "src/server/index.js"]
