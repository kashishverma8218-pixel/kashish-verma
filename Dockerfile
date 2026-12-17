# Stage 1: Build static frontend bundle
FROM node:22-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts firebase-applet-config.json ./
COPY public ./public
COPY src ./src

RUN npm run build

# Stage 2: Minimal non-root production runtime
FROM node:22-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY server.ts ./server.ts
COPY server ./server
COPY src/types ./src/types
COPY tsconfig.json ./tsconfig.json
COPY firebase-applet-config.json ./firebase-applet-config.json

RUN rm -f ./server/*.test.ts && chown -R node:node /app

USER node

EXPOSE 8080

CMD ["npm", "run", "start"]
