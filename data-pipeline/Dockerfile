# PRISM Data API image. Build from this folder:  docker build -t prism-data-api .
# The same image runs the API (default), the scheduler (node src/worker.ts) and the CLI.
FROM node:24-slim

ENV NODE_ENV=production \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    RAW_DATA_DIR=/data/raw
RUN corepack enable

WORKDIR /app
# Install dependencies first so this layer is cached when only source code changes.
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

COPY src src

RUN mkdir -p /data/raw && chown node:node /data/raw
USER node
EXPOSE 8000
# Node 24 runs TypeScript directly (type stripping): no build step.
CMD ["node", "src/server.ts"]
