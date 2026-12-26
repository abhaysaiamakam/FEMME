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

# ---- speech for the demonstration: docker-compose.voice.yml only ----
# whisper.cpp turns a recording into words on this computer. The model is not in the image: the compose file lends it from the laptop.
FROM node:${NODE_VERSION}-slim AS whisper
RUN apt-get update && apt-get install -y --no-install-recommends g++ cmake make && rm -rf /var/lib/apt/lists/*
ADD --checksum=sha256:7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445 https://github.com/ggml-org/whisper.cpp/archive/refs/tags/v1.9.6.tar.gz /src.tar.gz
RUN mkdir /src && tar xzf /src.tar.gz -C /src --strip-components=1 \
    && cmake -S /src -B /out -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
         $([ "$(uname -m)" = aarch64 ] && echo -DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16) -DWHISPER_BUILD_TESTS=OFF \
    && cmake --build /out --target whisper-cli -j 6

FROM demo AS demo-voice
USER root
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=whisper /out/bin/whisper-cli /usr/local/bin/whisper-real
# whisper takes 4 processors unless told otherwise; with most of the laptop's it answers in half the time
RUN printf '#!/bin/sh\nn=$(($(nproc) - 2)); [ $n -gt 12 ] && n=12; [ $n -lt 2 ] && n=2\nexec whisper-real -t $n "$@"\n' > /usr/local/bin/whisper-cli && chmod 755 /usr/local/bin/whisper-cli
USER node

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
