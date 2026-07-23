FROM node:20-bookworm-slim AS builder

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ git openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY shared/package.json shared/package.json

RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY . .

ENV DATABASE_URL=file:/app/database/gitsense.db
RUN npx prisma generate --schema backend/prisma/schema.prisma
RUN npm run build

FROM node:20-bookworm-slim AS runtime

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends git openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=6868
ENV FRONTEND_ORIGIN=http://localhost:6868
ENV DATABASE_URL=file:/app/database/gitsense.db

COPY package.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY shared/package.json shared/package.json
COPY tsconfig.base.json ./
COPY backend backend
COPY shared shared
COPY --from=builder /app/frontend/dist frontend/dist
COPY --from=builder /app/node_modules node_modules
COPY docker-entrypoint.sh docker-entrypoint.sh

RUN chmod +x docker-entrypoint.sh \
  && mkdir -p /app/database

EXPOSE 6868

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["npm", "start", "--workspace", "backend"]
