FROM node:22-bookworm-slim

WORKDIR /app

# Railway injects PORT; inside the container the server must bind 0.0.0.0 so the
# platform proxy / private network can reach it. COOKIE_SECURE=true matches the
# HTTPS public domain served by the frontend Nginx service.
ENV HOST=0.0.0.0 \
    PORT=3000 \
    DB_SCHEMA=diet \
    COOKIE_SECURE=true \
    IMAGE_STORAGE_DIR=/app/.local-storage/meal-images

# Install all dependencies (tsx is a devDependency but is used by the real
# production entry `npm run start` -> `tsx server.ts`). --legacy-peer-deps
# matches how this lockfile was produced: @vitest/coverage-v8@^4.1.12 has a
# peer conflict with vitest@^3.2.7 in package.json (documented in README).
COPY package.json package-lock.json ./
RUN npm ci --include=dev --legacy-peer-deps && npm cache clean --force

COPY prisma ./prisma
COPY prisma7.config.ts tsconfig.json ./
# Generate the Prisma client (output: ../generated/prisma) during the image build
# and fail fast if the generated entrypoint is missing.
RUN npm run prisma:generate && test -f generated/prisma/client.ts

COPY server.ts ./
COPY src ./src
RUN npm run typecheck

ENV NODE_ENV=production

# Local filesystem root for unconfirmed photo-meal draft images. Attach a
# Railway volume here (or override IMAGE_STORAGE_DIR) if draft previews must
# survive restarts / redeployments.
RUN mkdir -p "$IMAGE_STORAGE_DIR"

EXPOSE 3000

# Real production entry from package.json: reads PORT / HOST from the platform.
CMD ["npm", "run", "start"]
