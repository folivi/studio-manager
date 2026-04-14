# Build stage
FROM oven/bun:1 AS build
WORKDIR /app

COPY package.json bun.lockb* ./
RUN bun install --frozen-lockfile

COPY . .
RUN bunx tsc --noEmit

# Runtime stage
FROM oven/bun:1-slim
WORKDIR /app

COPY --from=build /app .

EXPOSE 3000
ENV NODE_ENV=production

HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD curl -sf http://localhost:${PORT:-3000}/health || exit 1

CMD ["bun", "src/index.ts"]
