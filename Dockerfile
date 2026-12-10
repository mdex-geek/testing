FROM oven/bun:1 AS base
WORKDIR /app

FROM base AS install
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM base AS release
ENV NODE_ENV=production
COPY --from=install /app/node_modules ./node_modules
COPY index.ts package.json ./
RUN mkdir -p /app/data && chown -R bun:bun /app
USER bun
EXPOSE 3000
CMD ["bun", "run", "index.ts"]
