FROM node:20-alpine

WORKDIR /app

COPY package.json LICENSE README.md ./
COPY core ./core
COPY dashboard ./dashboard
COPY integrations ./integrations
COPY scripts ./scripts
COPY server ./server
COPY types ./types
COPY widget ./widget

RUN npm run build \
  && mkdir -p /data \
  && chown -R node:node /app /data

USER node

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    VOUCHA_DATA_FILE=/data/voucha-data.json

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/cli.mjs"]
