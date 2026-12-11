FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    APP_TIMEZONE=Asia/Jakarta \
    PRIVATE_ASSETS_DIR=/app/content/packages/skd-2026-p1/assets
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY drizzle ./drizzle
COPY content/packages/skd-2026-p1 ./content/packages/skd-2026-p1
COPY scripts ./scripts
COPY app ./app
COPY package.json tsconfig.json ./
RUN chown -R node:node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["sh", "-c", "npx tsx scripts/bootstrap-db.ts && npm run start"]
