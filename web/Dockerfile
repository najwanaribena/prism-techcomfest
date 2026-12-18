# Multi-stage Dockerfile untuk PRISM Web (Next.js standalone)
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci || npm install

FROM node:24-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
# Standalone output does not include public/ (logos, geo, auth images, llms.txt): copy it explicitly.
COPY --from=builder /app/public ./public
COPY --from=builder /app/db ./db
COPY --from=deps /app/node_modules/postgres ./node_modules/postgres

USER node
EXPOSE 3000
CMD ["node", "server.js"]
