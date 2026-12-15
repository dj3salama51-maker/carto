FROM node:24-alpine

WORKDIR /app

# Copy workspace manifests first for Docker layer caching of node_modules
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY apps/customer/package.json ./apps/customer/package.json
COPY apps/delivery/package.json ./apps/delivery/package.json
COPY apps/merchant/package.json ./apps/merchant/package.json
COPY apps/admin/package.json ./apps/admin/package.json

RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund

COPY scripts ./scripts
COPY packages ./packages
COPY apps ./apps

RUN npm run build

ENV NODE_ENV=production
ENV PORT=4000
ENV DB_PATH=/app/data/carto.db
ENV AI_PROVIDER=local
ENV CORS_ORIGIN=*

EXPOSE 4000

CMD ["node", "apps/server/dist/index.js"]
