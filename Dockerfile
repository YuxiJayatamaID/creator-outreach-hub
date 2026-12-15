FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL
ENV VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY
RUN npm run build

FROM rust:1-bookworm AS backend
WORKDIR /app
COPY server/ server/
RUN cargo build --release --locked --manifest-path server/Cargo.toml

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --create-home hub
WORKDIR /app
COPY --from=frontend /app/dist ./dist
COPY --from=backend /app/server/target/release/creator-outreach-server /usr/local/bin/creator-outreach-server
ENV BIND_ADDRESS=0.0.0.0:3001
ENV DIST_DIR=/app/dist
USER hub
EXPOSE 3001
CMD ["creator-outreach-server"]
