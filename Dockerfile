# ── Stage 1: build the React frontend + compile the TypeScript server ─────────
FROM node:22-alpine AS build
WORKDIR /app

# Install all deps (incl. dev — needed for vite AND typescript/@types) for both builds
COPY package.json package-lock.json ./
RUN npm ci

# Build the frontend into dist/
COPY vite.config.js index.html ./
COPY src ./src
RUN npm run build

# Compile the backend (P1 TypeScript port) — emits server.js/scheduler-pg.js/
# db-pg.js/config.js/auth.js next to their .ts sources (see tsconfig.json:
# no outDir, so tsc writes in-place). scheduler.js/db-compat.js (sql.js) are
# deliberately NOT compiled here — they stay hand-written JS, the frozen
# sqlite-era regression baseline (test/scheduler.test.js), not part of the app.
COPY tsconfig.json ./
COPY server.ts scheduler-pg.ts db-pg.ts config.ts auth.ts audit.ts ./
RUN npm run build:server

# ── Stage 2: runtime (compiled server + prebuilt frontend) ────────────────────
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Only production deps needed to run the server (express, pg, multer, xlsx) —
# typescript/@types never ship, they only existed for the build-stage compile
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Compiled server code from stage 1 (not the .ts source — runtime has no tsc)
COPY --from=build /app/server.js /app/scheduler-pg.js /app/db-pg.js /app/config.js /app/auth.js /app/audit.js ./
# Frontend built in stage 1
COPY --from=build /app/dist ./dist

# Run as the unprivileged 'node' user
RUN chown -R node:node /app
USER node

EXPOSE 3002
CMD ["node", "server.js"]
