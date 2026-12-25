# FEMME backend (NestJS API; currently also runs the outbox dispatcher and BullMQ worker in-process).
# Build:       docker build -t femme-backend ./backend
# Run:         docker run --env-file backend/.env -p 127.0.0.1:4000:4000 femme-backend
# Migrations:  docker build --target build -t femme-backend-build ./backend
#              docker run --env-file backend/.env -e FEMME_PRISMA_APPROVED_DATABASE=<database> femme-backend-build pnpm exec prisma migrate deploy --config prisma7.config.ts
#              (Prisma loads no .env and refuses an unapproved database: backend/README.md, "Database commands".)

ARG NODE_VERSION=26
ARG PNPM_VERSION=11.25.0

FROM node:${NODE_VERSION}-slim AS base
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /app

# ---- dependencies (all, for building) ----
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# ---- build: generate Prisma client and compile ----
FROM deps AS build
COPY . .
RUN pnpm exec prisma generate --config prisma7.config.ts \
    && pnpm build

# ---- demonstration: docker-compose.yml only ----
# Keeps the Prisma command and the sample files, which the runtime image leaves out. It holds no secret and refuses any database but a demonstration one.
FROM build AS demo
# The demonstration's drafts live with the records: the build is given that folder as `docs`.
COPY --from=docs engineering/*DRAFT*.json /docs/engineering/
COPY --from=docs clinical-governance/*draft*.json /docs/clinical-governance/
RUN mkdir /data && chown node:node /data && ln -s /data/logins.env .env.demo-logins && ln -s /data/new-accounts .env.demo-logins.new
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]

# ---- production dependencies only (pruned from the same install; no second download) ----
FROM deps AS prod-deps
RUN pnpm prune --prod

# ---- runtime ----
FROM node:${NODE_VERSION}-slim AS runtime
ENV NODE_ENV=production \
    PORT=4000 \
    LISTEN_HOST=0.0.0.0
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
