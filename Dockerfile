FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY scripts ./scripts
COPY packages ./packages
COPY apps ./apps

RUN npm install && npm run build

ENV NODE_ENV=production
ENV PORT=4000
ENV DB_PATH=/tmp/carto.db
ENV AI_PROVIDER=local
ENV CORS_ORIGIN=*

EXPOSE 4000

CMD ["node", "apps/server/dist/index.js"]
