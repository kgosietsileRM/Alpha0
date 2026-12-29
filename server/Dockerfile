# Alpha0 server — site + API in one container.
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production A0_PORT=8787 A0_HOST=0.0.0.0

# Build the site with Python (generator), then ship only what runs.
COPY tools/ /app/tools/
COPY site/ /app/site/
COPY server/ /app/server/
RUN apk add --no-cache python3 && python3 /app/tools/build_site.py && apk del python3 \
    && addgroup -S alpha0 && adduser -S alpha0 -G alpha0 \
    && mkdir -p /app/server/data && chown -R alpha0:alpha0 /app/server/data

USER alpha0
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:8787/api/health | grep -q '"ok":true' || exit 1
WORKDIR /app/server
CMD ["node", "index.js"]
