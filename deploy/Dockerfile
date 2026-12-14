FROM node:22-slim
# gnokey (Go) needs the system CA bundle to reach the RPC over TLS.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY web/dist ./dist
COPY web/server ./server
COPY scripts/gimbal-keeper.mjs /app/scripts/gimbal-keeper.mjs
# gnokey signs the test account's transactions; statically linked.
COPY gnokey /usr/local/bin/gnokey
ENV PORT=3000
CMD ["node", "server/index.mjs"]
